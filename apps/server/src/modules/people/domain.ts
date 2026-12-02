/**
 * Deriving a person's authority from what was pushed (D68) and mapped (D85). Pure: no I/O, no clock.
 *
 * A group's meaning is a key in its `externalId`, and four keys carry one: `unit:<unitId>` makes the member an
 * employee of that unit and names it with the group's `displayName`; `unit-manager:<unitId>` makes the member its
 * manager, which wins over `unit:` for the same unit; `capability:<name>` gives a capability of the closed list;
 * `position:<code>` gives the person that position, named with the group's `displayName` (D108 item 5), which says what
 * the person is and by itself decides no access; like any provisioned group it can be mapped to a capability (D85). A
 * key is read as the SCIM boundary accepts it (`readScimGroupKey`). The boundary refuses the key `protected` (D93) and a
 * key written wrong, such as a reserved word in another case, a unit id with space around it or a capability outside
 * the list (D96), but a group stored before either decision keeps its row: a key written wrong gives nobody anything
 * here, and only a `protected` row stored before D93 sets the `protected` flag below, which D93 keeps and nothing
 * reads. Any other group gives nothing here; a rules row (group to capability) may give a capability, and a row of the
 * other table (group to relation, D121) a relation to people by grant, which no group key gives and which is never a
 * capability (D118). A person with no unit membership has no active grant, so a mapping mistake fails closed.
 */
import {
  CAPABILITIES,
  ENTITY_KEY_MAX,
  EmploymentSchema,
  byUnitId,
  RELATION_GRANTS,
  PROVISIONED_KEY_LENGTH,
  UNIT_IDENTIFIER_LIMIT,
  UNIT_IDENTIFIER_TYPE_LENGTH,
  UNIT_IDENTIFIER_VALUE_LENGTH,
  checkContract,
  isCapability,
  isRelationGrant,
  relationGrantsOf,
  type Capability,
  type RelationGrant,
  type DirectoryPhone,
  type DirectoryPhoto,
  type Employment,
  type ManagerGap,
  type OrganisationOverview,
  type OrganisationReporting,
  type OrganisationUnit,
  type Position,
  type Role,
  type UnitIdentifier,
  type UserStatus,
} from '@clew/contracts';
import {
  UNIT_KEY,
  MANAGER_KEY,
  CAPABILITY_KEY,
  POSITION_KEY,
  PROTECTED_KEY,
  readScimGroupKey,
  reservedScimGroupKey,
} from '@clew/contracts/scim-group-key';

/**
 * The unit a group's key names, whichever of the unit's two groups it is; undefined for any other key, one written
 * wrong among them (`readScimGroupKey`).
 */
export const unitOfKey = (externalId: string | null | undefined): string | undefined => {
  const key = readScimGroupKey(externalId);
  return key && (key.prefix === UNIT_KEY || key.prefix === MANAGER_KEY) ? key.value : undefined;
};
/**
 * The position a `position:` group's key names (D108 item 5); undefined for any other key, and for a key D96 refuses
 * (nothing after the prefix, or space around the code), which a group stored before the key was read may still carry.
 */
export const positionOfKey = (externalId: string | null | undefined): string | undefined => {
  const key = readScimGroupKey(externalId);
  return key?.prefix === POSITION_KEY ? key.value : undefined;
};
/** Positions in the order of their codes, compared as text without a locale, as the store orders them. */
export const byCode = (a: Position, b: Position) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
/**
 * D108 item 5: the positions a person's memberships give, one per `position:` group, labelled with the group's name, by
 * code. Tied to the person and not to a unit: a person with two positions holds both wherever they are placed.
 */
export function derivePositions(memberships: readonly Membership[]): Position[] {
  const labels = new Map<string, string>();
  for (const m of memberships) {
    const code = positionOfKey(m.externalId);
    if (code !== undefined) labels.set(code, m.label);
  }
  return [...labels].map(([code, label]) => ({ code, label })).sort(byCode);
}
/** Whether a person holds the same positions as before, by code: a renamed position is the same position. */
export const samePositions = (held: readonly Position[], derived: readonly Position[]) => {
  const codes = new Set(held.map(p => p.code));
  return codes.size === derived.length && derived.every(p => codes.has(p.code));
};
export interface Membership {
  externalId: string;
  label: string;
}
/** One row of D85's table: a group gives its members a capability. */
export interface GroupCapabilityRule {
  groupExternalId: string;
  capability: string;
}
/** One row of D121's table: a group gives its members a relation to people by grant, one of `RELATION_GRANTS`. */
export interface GroupRelationRule {
  groupExternalId: string;
  relation: string;
}
/**
 * One of a person's units with their role there (D149): `manager` where they lead the unit, `employee` where
 * they belong to it without leading it.
 */
export interface Assignment {
  unitId: string;
  role: Role;
}
/**
 * A unit the person is assigned to: labelled by its `unit:` group, else as the unit table knows it, else by its id. One
 * per assignment, so the unit row exists before the assignment that references it (a manager of a unit nobody has
 * pushed a `unit:` group for yet).
 */
export interface DerivedUnit {
  id: string;
  label: string;
}
/** An assignment with its unit's label, as the grant carries it (D135). */
export interface GrantAssignment extends Assignment {
  unitLabel: string;
}
/**
 * The grant projection (`auth_access_grant`): the unit the person acts as with its label, whether they are a manager,
 * the capabilities, the relations to people by grant, and their assignments. `role` is `manager` when somebody reports
 * to them or they lead a unit (D149); it does not say that they lead `unitId`. `relations` is present only when
 * the person holds one (D121), sorted. `assignments` is every unit they belong to or lead with their role there (D135),
 * sorted by unit id, and absent only when there is one and it says what `unitId` and `role` already say.
 */
export interface Grant {
  unitId: string;
  unitLabel: string;
  role: Role;
  capabilities: Capability[];
  relations?: RelationGrant[];
  assignments?: GrantAssignment[];
}
export interface Derived {
  /** Every unit the person belongs to or leads, sorted by unit id. */
  units: DerivedUnit[];
  /** The units the person belongs to, by unit id: where they are employed, and the `unit:` groups they are in. */
  belongs: string[];
  /** The units the person leads, by unit id: the `unit-manager:` groups they are in. */
  leads: string[];
  /** One for each of those units, sorted by unit id: `manager` where they lead it, `employee` where they only belong. */
  assignments: Assignment[];
  /**
   * The unit the person acts as, with their role on it (D149): the unit of their first employment; for a person
   * the directory sends no employment for, a unit they lead before one they are placed on, then the lowest unit id
   * (D135). Its unit is the grant's `unitId`, and decides who reaches a connector; the others travel beside it.
   */
  active: Assignment | undefined;
  /** Whether the person is a manager: somebody reports to them, or they lead a unit (D149). */
  role: Role;
  capabilities: Capability[];
  /** D121: the relations the person's groups give by grant, sorted; empty for nearly everyone. */
  relations: RelationGrant[];
  protected: boolean;
  grant: Grant | undefined;
  /** D108 item 5: what the person is, by code. Never part of the grant: a position gives no access. */
  positions: Position[];
}
/**
 * What the directory says of a person beyond the groups they are in (D149): the units of their current
 * employments, in the directory's order and only those the organisation holds, and whether an active person reports to
 * them. Both are read when the person is derived, and neither is worked out from the tree.
 */
export interface Standing {
  employed: readonly string[];
  reports: boolean;
}
/**
 * The unit a person acts as when the directory sends no employment for them (D135, D101 item 8): a unit they lead
 * before one they are placed on, then the lowest unit id by `byUnitId` from the contracts, the comparator the
 * authorization fingerprint orders assignments by too, so `Skola` comes before `förskola`, `z` before `ä` and `10`
 * before `9`. Both adapters reach it through this one derivation.
 */
export function activeOf(assignments: readonly Assignment[]): Assignment | undefined {
  return [...assignments].sort(
    (a, b) => Number(b.role === 'manager') - Number(a.role === 'manager') || byUnitId(a.unitId, b.unitId),
  )[0];
}
/**
 * `knownLabels` names units the person leads or is employed on without a `unit:` membership of their own, from the
 * unit table and the unit groups; a unit known nowhere is labelled by its id.
 *
 * Three facts are kept apart and none is worked out from another (D147 items 6 and 9). A person **belongs** to the
 * units of their current employments, and to any unit whose `unit:` group they are in: the group is how a directory
 * that sends no employments says it, and how a placement away from the job is said. They **lead** the units whose
 * `unit-manager:` group they are in. And somebody **reports** to them when an employment names them. They are a manager
 * when they lead a unit or somebody reports to them, and the unit they act as is the one they are employed on.
 */
export function deriveAuthority(
  memberships: readonly Membership[],
  rules: readonly GroupCapabilityRule[],
  knownLabels: Readonly<Record<string, string>> = {},
  relationRules: readonly GroupRelationRule[] = [],
  standing: Standing = { employed: [], reports: false },
): Derived {
  const leads = new Set<string>(),
    belongs = new Set<string>(standing.employed),
    labels = new Map<string, string>(),
    capabilities = new Set<Capability>(),
    held = new Set(memberships.map(m => m.externalId));
  let isProtected = false;
  for (const m of memberships) {
    const key = readScimGroupKey(m.externalId);
    if (key?.prefix === MANAGER_KEY) leads.add(key.value);
    else if (key?.prefix === UNIT_KEY) {
      belongs.add(key.value);
      labels.set(key.value, m.label);
    } else if (key?.prefix === CAPABILITY_KEY) {
      if (isCapability(key.value)) capabilities.add(key.value);
    } else if (m.externalId === PROTECTED_KEY) isProtected = true;
  }
  for (const row of rules)
    if (held.has(row.groupExternalId) && isCapability(row.capability)) capabilities.add(row.capability);
  // D121: only a row of the relation table gives a relation; no group key does, and a capability never is one.
  const related = new Set<RelationGrant>();
  for (const row of relationRules)
    if (held.has(row.groupExternalId) && isRelationGrant(row.relation)) related.add(row.relation);
  // One row a unit: `manager` where they lead it, whether or not they also belong to it; `employee` where they only belong.
  const assignments = [...new Set([...belongs, ...leads])]
    .map((unitId): Assignment => ({ unitId, role: leads.has(unitId) ? 'manager' : 'employee' }))
    .sort((a, b) => byUnitId(a.unitId, b.unitId));
  // The unit they act as: where they are employed, first employment first. A directory that sends no employment for the
  // person leaves the choice to the groups, as before (D135).
  const employedOn = standing.employed[0],
    active = employedOn !== undefined ? assignments.find(a => a.unitId === employedOn) : activeOf(assignments),
    role: Role = leads.size > 0 || standing.reports ? 'manager' : 'employee',
    sorted = [...capabilities].sort(),
    relations = RELATION_GRANTS.filter(r => related.has(r)),
    labelOf = (unitId: string) => labels.get(unitId) ?? knownLabels[unitId] ?? unitId,
    // Left out only when there is one unit and its role is the person's own: then `unitId` and `role` say it all.
    plain = assignments.length === 1 && assignments[0]!.role === role;
  return {
    units: assignments.map(a => ({ id: a.unitId, label: labelOf(a.unitId) })),
    belongs: [...belongs].sort(byUnitId),
    leads: [...leads].sort(byUnitId),
    assignments,
    active,
    role,
    capabilities: sorted,
    relations,
    protected: isProtected,
    grant: active && {
      unitId: active.unitId,
      unitLabel: labelOf(active.unitId),
      role,
      capabilities: sorted,
      ...(relations.length ? { relations } : {}),
      // D135: every unit rides on the grant with the role there, unless the one unit and the role above say it all.
      ...(plain
        ? {}
        : { assignments: assignments.map(a => ({ unitId: a.unitId, unitLabel: labelOf(a.unitId), role: a.role })) }),
    },
    positions: derivePositions(memberships),
  };
}
/** The relations a stored grant carries (D121), only those of the closed list, in its order. */
export const grantRelations = (grant: { relations?: readonly string[] } | undefined): RelationGrant[] =>
  relationGrantsOf(grant?.relations);
/**
 * Whether a group with this key can give its members anything: a key with meaning (`unit:`, `unit-manager:`,
 * `capability:`, read as `deriveAuthority` reads it, and `position:`, which `derivePositions` reads), or one a capability or relation mapping
 * of the organisation names. A write of any other group moves nobody's grant, whatever it does to the group, so nobody
 * is derived for it. A key whose shape is written
 * wrong is one: a reserved word in another case or with space in or before it, or a prefix without an id or a name or
 * with space around it, which the SCIM boundary refuses (D96) and a group stored before then may still carry. A
 * `capability:` key read as one counts whether or not its name is in the closed list: one outside it gives nothing,
 * but its members are derived when it is written, so a name a later release takes off the list is taken back from
 * them. `protected` is matched only because `deriveAuthority` reads it, on a row stored before D93.
 */
export function givesAuthority(
  key: string | null,
  rules: readonly (GroupCapabilityRule | GroupRelationRule)[],
): boolean {
  return (
    key !== null &&
    (readScimGroupKey(key) !== undefined || key === PROTECTED_KEY || rules.some(row => row.groupExternalId === key))
  );
}
/**
 * Whether two grants carry the same assignments (D135): the same units, each with the same role and label, in any
 * order. Compared field by field, never as text: a JSON column gives back neither the order of the keys it was written
 * with nor the order of the units, and the database does not order unit ids as `byUnitId` does.
 */
function sameAssignments(a: readonly GrantAssignment[] = [], b: readonly GrantAssignment[] = []) {
  if (a.length !== b.length) return false;
  const held = new Map(b.map(x => [x.unitId, x]));
  return a.every(x => {
    const y = held.get(x.unitId);
    return !!y && y.role === x.role && y.unitLabel === x.unitLabel;
  });
}
/** Whether two grant projections carry the same authority and label, so an unchanged derivation writes no audit row. */
export function sameGrant(a: Grant | undefined, b: Grant | undefined) {
  if (!a || !b) return a === b;
  const ra = grantRelations(a),
    rb = grantRelations(b);
  return (
    a.unitId === b.unitId &&
    a.unitLabel === b.unitLabel &&
    a.role === b.role &&
    a.capabilities.length === b.capabilities.length &&
    a.capabilities.every((c, i) => c === b.capabilities[i]) &&
    ra.length === rb.length &&
    ra.every((r, i) => r === rb[i]) &&
    sameAssignments(a.assignments, b.assignments)
  );
}

// ---- The organisation tree (D99): the pure half. Units and placements in, what a page draws out.

/** A node as pushed: a `unit:` group's unit id, name and the unit above it. */
export interface TreeUnit {
  id: string;
  label: string;
  parentId: string | null;
}
/**
 * One of a person's units as the store holds it (D149): `role` is `manager` where they lead the unit, and
 * `belongs` says whether they are of it, by an employment or its `unit:` group. Someone who leads a unit they are
 * employed elsewhere than is its manager and does not belong to it; one who only belongs is an `employee`.
 */
export interface HeldUnit {
  unitId: string;
  role: Role;
  belongs: boolean;
}
/** One person on one unit, as `HeldUnit` says it, or a person on none (`unitId` and `role` null, `belongs` false). */
export interface Placement {
  hasPhoto?: boolean;
  title?: string;
  personId: string;
  name: string;
  enabled: boolean;
  unitId: string | null;
  role: Role | null;
  belongs: boolean;
  /** The unit the person acts as (D149), from the grant projection, the same on each of their rows; null without one. */
  homeUnitId: string | null;
}
export const bySwedish = (a: string, b: string) => a.localeCompare(b, 'sv');
/**
 * D100: what the people list of Administration › Användare is narrowed by, as a store reads it. Every part narrows
 * further and an absent part narrows nothing. `words` each match, without regard to case, somewhere in the name, the
 * title (D110), the user name, the e-mail or the title of one of the person's employments (D114). `unitIds` is an
 * assignment on one of the units, `role` an assignment with that role, and the two together one assignment that is
 * both. `status` is the row's reading of access (`UserStatus`), `capability` a capability on the grant, and `personId`
 * the one person with that id.
 */
export interface UserSearch {
  words?: readonly string[];
  personId?: string;
  unitIds?: readonly string[];
  role?: Role;
  status?: UserStatus;
  capability?: string;
}
/**
 * The words of a typed search, in their composed form (NFC), as user names are kept (L12), and in lower case as Swedish
 * folds it; at most eight, so a pasted text stays one query. A word pasted decomposed, as from a file name, is the word.
 */
export const searchWords = (text: string | undefined): string[] =>
  (text ?? '').normalize('NFC').toLocaleLowerCase('sv').split(/\s+/).filter(Boolean).slice(0, 8);
/**
 * A unit with every unit below it in the tree (D99), the unit first. A unit the tree does not name is itself alone,
 * and each unit is taken once, so a stored chain that were ever a cycle ends.
 */
export function branchOf(tree: readonly TreeUnit[], unitId: string): string[] {
  const below = new Map<string, string[]>();
  for (const u of tree) if (u.parentId !== null) below.set(u.parentId, [...(below.get(u.parentId) ?? []), u.id]);
  const branch = new Set([unitId]);
  for (const id of branch) for (const next of below.get(id) ?? []) branch.add(next);
  return [...branch];
}
/**
 * Who leads a unit (D99 item 4): its managers who are active. A deactivated manager leads nobody, so a unit whose only
 * manager is deactivated passes the line through as a unit without one does. Everything that reads the line asks here.
 */
export const leadsUnit = (p: { role: Role | null; enabled: boolean }) => p.enabled && p.role === 'manager';
/**
 * D147: whom a person reports to, of the pairs the employments name. `active` is who may be a manager: a deactivated
 * person is nobody's. Someone the person names who names the person back is not their manager either: a chain that
 * comes round is neither's line, as Personal's list reads it. The answer is the people who do manage the person, those
 * the chain comes round with (`round`), and why nobody manages them where nobody does: no employment names a manager, everyone named is deactivated, or everyone named
 * who is active names the person back.
 */
export function reportingOf(
  active: ReadonlySet<string>,
  named: ReadonlyArray<{ personId: string; managerId: string }>,
) {
  const byPerson = new Map<string, Set<string>>();
  for (const { personId, managerId } of named)
    if (managerId !== personId) byPerson.set(personId, (byPerson.get(personId) ?? new Set()).add(managerId));
  return (personId: string): { managers: string[]; round: string[]; gap?: ManagerGap } => {
    const all = [...(byPerson.get(personId) ?? [])],
      working = all.filter(id => active.has(id)),
      round = working.filter(id => byPerson.get(id)?.has(personId)),
      managers = working.filter(id => !round.includes(id));
    const gap: ManagerGap | undefined = !all.length
      ? 'none'
      : !working.length
        ? 'inactive'
        : !managers.length
          ? 'round'
          : undefined;
    return { managers, round, ...(gap ? { gap } : {}) };
  };
}
/**
 * Who is at the top of a reporting line, of `people`: no employment of theirs names a manager, and one of the others
 * reports to them. A person whose only manager is deactivated, or who reports in a circle, is not: that is a gap.
 */
export function topOfLine(people: Iterable<string>, reporting: ReturnType<typeof reportingOf>): Set<string> {
  const ids = [...people],
    reportedTo = new Set(ids.flatMap(id => reporting(id).managers));
  return new Set(ids.filter(id => reportedTo.has(id) && reporting(id).gap === 'none'));
}
/** The placements and named managers of one active person, scoped by the store to the reader's organisation. */
export type ReportingPerson = {
  id: string;
  homeUnitId: string | null;
  unitIds: string[];
  jobs: Array<{ unitId: string; managerId: string }>;
};

export const hasDirectoryPage = (userName: string | null) => !!userName && [...userName].length <= ENTITY_KEY_MAX;

/**
 * The links between units that the employments make: from the unit of a job to the home placement of the manager it
 * names (D147, D149). A manager placed on the job's own unit is reported to inside it, wherever their home placement
 * is: somebody whose first employment is elsewhere leads the people beside them, not a second unit's.
 */
export function reportingBetweenUnits(people: readonly ReportingPerson[]): OrganisationReporting {
  const placements = new Map(people.map(p => [p.id, new Set(p.unitIds)]));
  // A home placement is one of the person's own placements, so a manager whose home is the job's unit is placed on it.
  const homes = new Map(
    people.map(p => [p.id, p.homeUnitId && p.unitIds.includes(p.homeUnitId) ? p.homeUnitId : null]),
  );
  const reporting = reportingOf(
    new Set(homes.keys()),
    people.flatMap(p => p.jobs.map(job => ({ personId: p.id, managerId: job.managerId }))),
  );
  const units = new Map<string, Set<string>>();
  for (const person of people) {
    for (const unitId of person.unitIds) if (!units.has(unitId)) units.set(unitId, new Set());
    const managers = new Set(reporting(person.id).managers);
    for (const { unitId, managerId } of person.jobs) {
      if (!managers.has(managerId) || !person.unitIds.includes(unitId)) continue;
      if (placements.get(managerId)?.has(unitId)) continue;
      const managerUnitId = homes.get(managerId);
      if (managerUnitId) units.get(unitId)!.add(managerUnitId);
    }
  }
  return {
    units: [...units]
      .sort(([a], [b]) => byUnitId(a, b))
      .map(([unitId, managerUnitIds]) => ({ unitId, managerUnitIds: [...managerUnitIds].sort(byUnitId) })),
  };
}

/**
 * The tree an administrator reads. A unit people are assigned to without a `unit:` group is drawn as a root that was
 * not pushed, named as the unit table knows it; a parent that names no node is read as no parent, so every node is
 * drawn. Deactivated people are left out of every count. `named` is who the
 * organisation's people name as manager (D147), from which a unit says how many of its people report to nobody.
 */
export function organisationOf(
  tree: readonly TreeUnit[],
  placements: readonly Placement[],
  knownLabels: Readonly<Record<string, string>> = {},
  named: ReadonlyArray<{ personId: string; managerId: string }> = [],
): OrganisationOverview {
  const nodes = new Map<string, TreeUnit & { pushed: boolean }>();
  for (const unit of tree) nodes.set(unit.id, { ...unit, pushed: true });
  const active = placements.filter(p => p.enabled);
  for (const p of active)
    if (p.unitId !== null && !nodes.has(p.unitId))
      nodes.set(p.unitId, { id: p.unitId, label: knownLabels[p.unitId] ?? p.unitId, parentId: null, pushed: false });
  const parentOf = (id: string) => {
    const parent = nodes.get(id)?.parentId;
    return parent && parent !== id && nodes.has(parent) ? parent : null;
  };
  const managers = new Map<string, OrganisationUnit['managers']>(),
    placed = new Map<string, number>(),
    homes = new Map<string, string>();
  // D149: the unit a person acts as, where it is one they belong to.
  for (const p of active)
    if (p.belongs && p.unitId !== null && p.unitId === p.homeUnitId) homes.set(p.personId, p.unitId);
  // D149: who leads a unit and who belongs to it are counted apart. Someone who leads a unit they are employed
  // elsewhere than is its manager and is counted where they belong, and the unit's card says where that is.
  for (const p of active) {
    if (p.unitId === null) continue;
    if (p.belongs) placed.set(p.unitId, (placed.get(p.unitId) ?? 0) + 1);
    if (leadsUnit(p)) {
      const home = p.belongs ? undefined : homes.get(p.personId);
      managers.set(p.unitId, [
        ...(managers.get(p.unitId) ?? []),
        {
          id: p.personId,
          name: p.name,
          ...(p.hasPhoto && { hasPhoto: true }),
          ...(p.title && { title: p.title }),
          ...(home && { home: { unitId: home, unitLabel: nodes.get(home)?.label ?? home } }),
        },
      ]);
    }
  }
  // Each placement counts on its unit and on every unit above it, a person once however many units of the branch they
  // are on; `seen` ends the walk if a stored chain were ever a cycle.
  const branch = new Map<string, Set<string>>();
  for (const p of active) {
    const seen = new Set<string>();
    for (let at = p.belongs ? p.unitId : null; at !== null && !seen.has(at); at = parentOf(at)) {
      seen.add(at);
      branch.set(at, (branch.get(at) ?? new Set()).add(p.personId));
    }
  }
  // D147: who reports to nobody, of the active people with a unit. Counted on each unit they belong to or lead, as
  // the unit's list of people shows them, and once for the organisation. Those at the top of a reporting line are
  // counted apart: a company's head is no gap in the directory. A head is counted where they belong, and on the
  // units they lead only when they belong to none: one head leading three units is otherwise read as three heads.
  const working = new Set(active.map(p => p.personId)),
    reporting = reportingOf(working, named),
    heads = topOfLine(working, reporting),
    employed = new Set(active.filter(p => p.belongs && p.unitId !== null).map(p => p.personId)),
    unmanaged = new Map<string, Set<string>>(),
    top = new Map<string, Set<string>>(),
    without = new Set<string>();
  for (const p of active) {
    if (p.unitId === null || !reporting(p.personId).gap) continue;
    if (heads.has(p.personId)) {
      if (p.belongs || !employed.has(p.personId)) top.set(p.unitId, (top.get(p.unitId) ?? new Set()).add(p.personId));
      continue;
    }
    unmanaged.set(p.unitId, (unmanaged.get(p.unitId) ?? new Set()).add(p.personId));
    without.add(p.personId);
  }
  const placedPeople = new Set(active.filter(p => p.unitId !== null).map(p => p.personId));
  return {
    units: [...nodes.values()]
      .map(n => ({
        unitId: n.id,
        unitLabel: n.label,
        parentId: parentOf(n.id),
        managers: (managers.get(n.id) ?? []).sort((a, b) => bySwedish(a.name, b.name) || a.id.localeCompare(b.id)),
        placed: placed.get(n.id) ?? 0,
        branch: branch.get(n.id)?.size ?? 0,
        // The tree passes no line on (D147): a unit is led by its own managers or by nobody.
        line: managers.get(n.id)?.length ? ('own' as const) : ('none' as const),
        unmanaged: unmanaged.get(n.id)?.size ?? 0,
        top: top.get(n.id)?.size ?? 0,
        pushed: n.pushed,
      }))
      .sort((a, b) => bySwedish(a.unitLabel, b.unitLabel) || a.unitId.localeCompare(b.unitId)),
    unplaced: new Set(active.filter(p => !placedPeople.has(p.personId)).map(p => p.personId)).size,
    unmanaged: without.size,
  };
}

// ---- SCIM (RFC 7643, RFC 7644): the pure half. Records in, resources and new records out; nothing read or written here.

import { SCIM, SCIM_MAX_RESULTS, ScimError, type ScimGroup, type ScimPatchOperation, type ScimUser } from './contracts';

interface DirectoryDetails {
  photos: DirectoryPhoto[];
  phoneNumbers: DirectoryPhone[];
  employments: Employment[];
}
/** A person as the store holds it for SCIM: the provisioning columns of `auth_person`. Instants are ISO strings. */
export interface UserRecord extends DirectoryDetails {
  id: string;
  organisationId: string;
  externalId: string | null;
  userName: string | null;
  name: string;
  email: string | null;
  /** D110: the person's title as the source words it; null when the source sent none. */
  title: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface GroupRecord {
  id: string;
  /** The organisation of the provisioner that pushed the group; a client sees its own organisation's groups only. */
  organisationId: string;
  externalId: string | null;
  /** The group's name: SCIM's `displayName`. */
  label: string;
  /** D99: on a `unit:` group, the unit id of the node above it in the organisation tree; null on a root and on any other group. */
  parentUnitId: string | null;
  /**
   * D148: on a `unit:` group, what other systems know the unit by, as the directory sent them and in its order; empty
   * on any other group.
   */
  unitIdentifiers: UnitIdentifier[];
  createdAt: string;
  updatedAt: string;
}
/** The fields a provisioner sets on a person. Portraits, contact numbers, employments and the core title are optional. */
export interface UserFields extends DirectoryDetails {
  externalId: string;
  userName: string;
  name: string;
  email: string;
  title: string | null;
  enabled: boolean;
}
export interface GroupFields {
  externalId: string | null;
  label: string;
  /** D99: the unit id of the parent, from the unit extension; null when the group carries none. */
  parent: string | null;
  /** D148: what other systems know the unit by, from the unit extension; empty when the group carries none. */
  identifiers: UnitIdentifier[];
  members: string[];
}

// ---- Erasure (Q7 of the 2026-11-12 users review, D123): what an operator's erasure of a deactivated person clears.

/**
 * What an erased identifier reads as in an audit row that keeps its event: one marker everywhere, so that whoever reads
 * the trail sees that a value was there and was erased. A field that held nothing (null, an empty string) keeps it, so
 * a rebind from no binding, or a release to none, still says so.
 */
export const ERASED = '[erased]';
/**
 * Where the audit trail holds a person's identifiers in the rows about them (`subject` is `person:<id>`), by action:
 * the keys of `details` that hold a user name, a source key, a claim's value or a sign-in subject. `scimUsecases` writes
 * the SCIM rows, and `@clew/db/auth` the identity rows, for the sign-in and for `scripts/identity-rebind.ts`. Every other
 * key of these rows, and every other row about the person, says who did what and when and names the person by their id
 * only, which stays: `changed` names attributes, not their values, and `identity.bound` the issuer and the claim's name.
 */
export const IDENTIFIERS_ABOUT: Readonly<Record<string, readonly string[]>> = {
  'scim.user.created': ['userName', 'externalId'],
  'scim.user.replaced': ['userName', 'externalId'],
  'scim.user.patched': ['userName', 'externalId'],
  'scim.user.deactivated': ['userName', 'externalId'],
  'scim.user.reactivated': ['userName', 'externalId'],
  'identity.conflict': ['value', 'subject'],
  'identity.rebound': ['oldSubject', 'newSubject'],
};
/**
 * The rows about someone else that name the person as the holder (`details.holder` is `person:<id>`): a sign-in
 * refused because the subject it came with was bound to the person, so that subject is the person's account. The
 * claim's value there is the claimed person's name and stays.
 */
export const IDENTIFIERS_AS_HOLDER: Readonly<Record<string, readonly string[]>> = {
  'identity.conflict': ['subject'],
};
/** The identifier keys in this row that still hold something to erase. */
export function auditKeysToErase(details: Readonly<Record<string, unknown>>, keys: readonly string[]): string[] {
  return keys.filter(key => {
    const value = details[key];
    return value !== undefined && value !== null && value !== '' && value !== ERASED;
  });
}
/**
 * The values a sign-in may have claimed for the person, which the authentication log keeps as `claim:<value>` when it
 * bound nobody: every user name they held, from their row, from the SCIM rows about them (a rename writes the new name)
 * and from the refused sign-ins that claimed them, and their e-mail address, which a claim holds when the identity
 * provider is set to send it. The log is matched without regard to case, as user names are; the marker and an empty
 * value are no name.
 */
export function namesHeld(
  person: Pick<UserRecord, 'userName' | 'email'>,
  audited: ReadonlyArray<{ action: string; details: Readonly<Record<string, unknown>> }>,
): string[] {
  const names = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === 'string' && value && value !== ERASED) names.add(value);
  };
  add(person.userName);
  add(person.email);
  for (const row of audited)
    add(
      row.action.startsWith('scim.user.')
        ? row.details.userName
        : row.action === 'identity.conflict'
          ? row.details.value
          : undefined,
    );
  return [...names];
}
/**
 * Erasure clears the name, contact details, portrait references, employments and title. It also releases the user
 * name and source key for reuse while the row, its id and every reference to it stay. An erased name is the empty
 * one. A record without a user name reads as its id wherever a user name is shown or written back (the SCIM resource,
 * `fieldsOf`, Administration › Användare): that is how the erasure replaces the user name with the id (D123). Stored as
 * none, it is no key: neither the id nor a name the person held resolves to them (`UserReads.userName` and `holders`),
 * so a started action about them is refused (D122), and it cannot collide with a name someone else holds. Storing the
 * id instead made the id resolve as their user name, and kept the name of a person whose id is their user name.
 */
export const erasedProfile = () => ({
  name: '',
  email: null,
  photos: [] as DirectoryPhoto[],
  phoneNumbers: [] as DirectoryPhone[],
  employments: [] as Employment[],
  title: null,
  userName: null,
  externalId: null,
});
/** How many of the person's fields hold something their erasure clears: none once they have been erased. */
export function heldFields(person: UserRecord): number {
  const held = (value: unknown) => (Array.isArray(value) ? value.length > 0 : value !== null && value !== '');
  return [
    person.name,
    person.email,
    person.photos,
    person.phoneNumbers,
    person.employments,
    person.title,
    person.userName,
    person.externalId,
  ].filter(held).length;
}

const need = (attribute: string): never => {
  throw new ScimError(400, `Attribute '${attribute}' is required.`, 'invalidValue');
};
/**
 * How a request body is read in, the same way for a full representation and for the values of a patch.
 *
 * RFC 7643 §2.1: attribute names are case insensitive, so `Title`, `Active` or `DisplayName` is the attribute and not
 * an unknown one that is ignored (which once cleared a title and enabled a person). The name as the schema writes it
 * wins over the same name in another case. §2.5: `null` is the same as leaving the attribute out, so a serializer that
 * writes every empty field as `null` is not refused for it. A name Clew does not read, an extension's included, is
 * kept as it stands and not looked into.
 */
type Names = { readonly [name: string]: Names | true };
const CONTACT_NAMES: Names = { value: true, type: true, primary: true, display: true },
  EMPLOYMENT_NAMES: Names = {
    unitId: true,
    externalId: true,
    primary: true,
    title: true,
    employmentType: true,
    startDate: true,
    employmentPercentage: true,
    managerId: true,
  },
  MEMBER_NAMES: Names = { value: true, display: true, $ref: true, type: true },
  IDENTIFIER_NAMES: Names = { type: true, value: true },
  NAME_NAMES: Names = { formatted: true, givenName: true, familyName: true };
const USER_NAMES: Names = {
  schemas: true,
  id: true,
  externalId: true,
  userName: true,
  displayName: true,
  name: NAME_NAMES,
  emails: CONTACT_NAMES,
  photos: CONTACT_NAMES,
  phoneNumbers: CONTACT_NAMES,
  [SCIM.employment]: { employments: EMPLOYMENT_NAMES },
  title: true,
  active: true,
};
const GROUP_NAMES: Names = { schemas: true, id: true, externalId: true, displayName: true, members: MEMBER_NAMES };
const PATCH_NAMES: Names = { schemas: true, Operations: { op: true, path: true, value: true } };
/** Deeper than any resource this server reads; a body nested past it is a mistake or an attempt on the stack. */
const MAX_DEPTH = 8;
const tooDeep = () => new ScimError(400, 'The request body is nested too deeply.', 'invalidSyntax');
/**
 * Whether a value nests deeper than `MAX_DEPTH`, counted as `plain` counts a body and without recursing, so a value of
 * any depth is measured without running out of stack.
 */
function nestsTooDeep(value: unknown): boolean {
  const open: Array<[unknown, number]> = [[value, 0]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [item, depth] = next;
    if (depth > MAX_DEPTH) return true;
    if (item && typeof item === 'object') for (const inner of Object.values(item)) open.push([inner, depth + 1]);
  }
  return false;
}
function plain(body: unknown, names: Names, nulls: 'dropped' | 'kept', depth = 0): unknown {
  if (depth > MAX_DEPTH) throw tooDeep();
  if (Array.isArray(body))
    return body.filter(item => nulls === 'kept' || item !== null).map(item => plain(item, names, nulls, depth + 1));
  if (!body || typeof body !== 'object') return body;
  const known = new Map(Object.keys(names).map(name => [name.toLowerCase(), name]));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === null && nulls === 'dropped') continue;
    const name = known.get(key.toLowerCase());
    if (name === undefined) out[key] = value;
    else if (name === key || !Object.hasOwn(body, name)) {
      const below = names[name]!;
      out[name] = below === true ? value : plain(value, below, nulls, depth + 1);
    }
  }
  return out;
}
const asResource = (body: unknown, names: Names, what: string): Record<string, unknown> => {
  const read = plain(body, names, 'dropped');
  if (read && typeof read === 'object' && !Array.isArray(read)) return read as Record<string, unknown>;
  throw new ScimError(400, `The request body is not a ${what} resource.`, 'invalidSyntax');
};
/**
 * A text attribute Clew stores: not empty, not only space, at most 512 characters, and nothing PostgreSQL cannot hold.
 * The limit is a provisioned key's (`PROVISIONED_KEY_LENGTH`), which the administration fields that name a key take, so
 * a key stored here is never refused where an administrator picks it (A6). It is counted as those fields count it,
 * in UTF-16 code units: a character outside the Basic Multilingual Plane is two of the 512.
 */
const asString = (value: unknown, path: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > PROVISIONED_KEY_LENGTH)
    throw new ScimError(
      400,
      `Attribute '${path}' needs a non-empty string of at most ${PROVISIONED_KEY_LENGTH} characters.`,
      'invalidValue',
    );
  if (/\p{Cs}/u.test(value))
    throw new ScimError(400, `Attribute '${path}' contains an invalid Unicode character.`, 'invalidValue');
  if (value.includes('\u0000'))
    throw new ScimError(400, `Attribute '${path}' holds a NUL character, which cannot be stored.`, 'invalidValue');
  return value;
};
/** The same where the attribute may be left out: absent, and an empty string, are both no value. */
const optional = (value: unknown, path: string): string | undefined =>
  value === undefined || value === '' ? undefined : asString(value, path);
/** A user name in the one form it is stored and matched in, so a name sent decomposed is the same name. */
const userNameForm = (value: string) => value.normalize('NFC');
/**
 * What a login is matched on is stored as exactly as a key is (D96). A user name with space at either end or a
 * control character in it matches no claim an identity provider sends, and beside it a second row with the clean
 * spelling would take that person's sign-ins, so it is refused by name; a deactivation beside it still goes through
 * (D113). It is kept NFC, as a filter on it is read.
 */
const asUserName = (value: unknown, path: string): string => {
  const name = asString(typeof value === 'string' ? userNameForm(value) : value, path);
  if (name !== name.trim() || /\p{Cc}/u.test(name))
    throw new ScimError(
      400,
      `Attribute '${path}' cannot begin or end with space or hold a control character.`,
      'invalidValue',
    );
  return name;
};
/** A boolean, or the word for one in any case: Entra sends `"True"` and `"False"`. */
const asBoolean = (value: unknown, path: string): boolean => {
  if (typeof value === 'boolean') return value;
  const word = typeof value === 'string' ? value.trim().toLowerCase() : undefined;
  if (word === 'true') return true;
  if (word === 'false') return false;
  throw new ScimError(400, `Attribute '${path}' needs a boolean.`, 'invalidValue');
};
const asObject = (value: unknown, path: string | undefined): Record<string, unknown> => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new ScimError(
    400,
    path ? `Path '${path}' needs an object value.` : 'A patch without a path needs an object value.',
    'invalidValue',
  );
};
/**
 * RFC 7644 §3.5.2.1 and §3.5.2.3 (D110 item 4): an `add` or a `replace` carries a value, on every resource and every
 * path, and one without is malformed. It is refused before anything reads the value: read as `null`, a missing value
 * once emptied a person's lists and took a unit's key or parent away, each with a 200. A JavaScript client sends it
 * when a lookup answers `undefined`, since `JSON.stringify` leaves the member out. An explicit `null` and a `remove`
 * are the ways to take an attribute away. `attribute` names the one attribute of an extension's object that the
 * object left out. About one operation's value (`invalidValue`), so beside a deactivation it waits (D113).
 */
const noValue = (op: 'add' | 'replace', path: string | undefined, attribute?: string) =>
  new ScimError(
    400,
    path === undefined
      ? `Operation '${op}' without a path requires a value.`
      : `Operation '${op}' on '${path}' requires a value${attribute ? ` for '${attribute}'` : ''}.`,
    'invalidValue',
  );
interface Email {
  value: string;
  type?: string;
  primary?: boolean;
}
/** SCIM contact values in a body or patch, with case-insensitive attribute names and shorthand string values. */
const contactEntries = (value: unknown, path: string): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : [value])
    .filter(item => item !== null && item !== undefined)
    .map(item => (typeof item === 'string' ? { value: item } : asObject(plain(item, CONTACT_NAMES, 'dropped'), path)));
/**
 * The addresses of a body or a patch value. An entry whose value is absent, `null`, empty or only space is no address
 * and is left out before one is chosen, as an unreadable phone number is (D114): a directory's empty secondary field
 * once refused the whole person. A value that is there and is not an address (a number, an object) is still refused by
 * name.
 */
const emailList = (value: unknown, path: string): Email[] =>
  contactEntries(value, path).flatMap(email =>
    email.value === undefined || (typeof email.value === 'string' && !email.value.trim())
      ? []
      : [
          {
            value: asString(email.value, path + '.value'),
            ...(typeof email.type === 'string' ? { type: email.type } : {}),
            ...(email.primary === true || String(email.primary).toLowerCase() === 'true' ? { primary: true } : {}),
          },
        ],
  );
/**
 * The one address Clew holds, of the addresses a client sent: one with `type: "work"` first, the primary before the
 * first (RFC 7643 §2.4: `primary` marks the preferred value); otherwise one without a type, likewise. `whole` says the
 * list is all the person has (a body, a `replace`): then an address of any other type is taken before none at all,
 * the primary before the first, so a home address is published when the work entry was blank. What an address is
 * called is the source's to answer for (D114); Clew does not refuse a person for it. Without `whole` the list is added
 * to what is held, and an address of another type is beside the one Clew holds.
 */
export function workEmail(emails: readonly Email[], whole: boolean): string | undefined {
  const preferred = (list: readonly Email[]) => list.find(email => email.primary) ?? list[0];
  return (
    preferred(emails.filter(email => email.type?.toLowerCase() === 'work')) ??
    preferred(emails.filter(email => !email.type)) ??
    (whole ? preferred(emails) : undefined)
  )?.value;
}
/**
 * D114: a person's phone numbers and employments are shown and decide nothing, so what Clew cannot read in them is
 * left out and never refuses the person, as a title is (D110): a number that is empty, `null`, not text or longer than
 * a number is; an entry with nothing in it. Having no phone number is not a mistake. What is refused is a request
 * that says something Clew cannot take as said: an employment without a unit or on a unit the organisation does not
 * hold (asked of the store), a list past `DETAIL_LIMIT`, `employments` written without the extension's URN, an `add`
 * or `replace` without a value and a `remove` of a whole list that carries a value.
 */
const DETAIL_LIMIT = 50;
const pastLimit = (attribute: string) =>
  new ScimError(400, `Attribute '${attribute}' carries at most ${DETAIL_LIMIT} entries.`, 'invalidValue');
function within<T>(rows: T[], attribute: string): T[] {
  if (rows.length > DETAIL_LIMIT) throw pastLimit(attribute);
  return rows;
}
/** Text as it is shown: a control character or half a surrogate pair becomes a space, cut at `length` characters. */
const shown = (value: unknown, length: number): string | null =>
  typeof value === 'string'
    ? Array.from(value.replace(/[\p{Cc}\p{Cs}]+/gu, ' ').trim())
        .slice(0, length)
        .join('')
        .trimEnd() || null
    : null;
const canonicalPhoneTypes = new Set(['work', 'mobile', 'home', 'fax', 'pager', 'other']);
const PHONE_LENGTH = 512,
  PHONE_TYPE_LENGTH = 64;
/** A number as sent, less the space around it; one cut short would be another number, so one too long is none. */
const phoneValue = (value: unknown): string | undefined => {
  const text = shown(value, PHONE_LENGTH + 1);
  return text && Array.from(text).length <= PHONE_LENGTH ? text : undefined;
};
/** The category: the standard's in lower case, the directory's own as written, "other" where none can be read. */
const phoneType = (value: unknown, fallback?: string): string => {
  const type = shown(value, PHONE_TYPE_LENGTH) ?? shown(fallback, PHONE_TYPE_LENGTH) ?? 'other';
  return canonicalPhoneTypes.has(type.toLowerCase()) ? type.toLowerCase() : type;
};
/** The numbers of a body or of a patch value: objects with a `value`, or the numbers themselves. */
function phoneList(value: unknown, targetType?: string): DirectoryPhone[] {
  return (Array.isArray(value) ? value : [value]).flatMap(item => {
    const entry =
      typeof item === 'string'
        ? { value: item }
        : item && typeof item === 'object' && !Array.isArray(item)
          ? (plain(item, CONTACT_NAMES, 'dropped') as Record<string, unknown>)
          : {};
    const number = phoneValue(entry.value);
    if (!number) return [];
    const type = phoneType(entry.type, targetType);
    if (targetType && targetType.toLowerCase() !== type.toLowerCase())
      throw new ScimError(
        400,
        `The number's type '${type}' is not the one the path names, '${targetType}'.`,
        'invalidValue',
      );
    return [{ type, value: number }];
  });
}

/** The directory's order, each entry once: two that are the same cannot be told apart, and a retried add adds nothing. */
function distinctEntries<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    const id = key(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
/** A complete SCIM photos list, or entries appended by an add. A retried add leaves the first copy in place. */
function directoryPhotos(value: unknown, kept: readonly DirectoryPhoto[] = []): DirectoryPhoto[] {
  const photos = [...kept];
  if (value === undefined || value === null) return photos;
  for (const row of contactEntries(value, 'photos')) {
    const type = typeof row.type === 'string' ? row.type.toLowerCase() : (row.type ?? 'photo');
    if (type !== 'photo' && type !== 'thumbnail')
      throw new ScimError(400, "Attribute 'photos.type' must be 'photo' or 'thumbnail'.", 'invalidValue');
    const address = row.value;
    const url =
      typeof address === 'string' &&
      address.length <= 2048 &&
      /^https:\/\//i.test(address) &&
      !/[\s\p{Cc}\p{Cs}\\#]/u.test(address)
        ? URL.parse(address)
        : null;
    if (!url || url.username || url.password || url.href.length > 2048)
      throw new ScimError(
        400,
        "Attribute 'photos.value' requires an absolute HTTPS URL of at most 2048 characters without credentials or a fragment.",
        'invalidValue',
      );
    if (!photos.some(photo => photo.type === type && photo.value === url.href)) photos.push({ type, value: url.href });
    if (photos.length > 2) throw new ScimError(400, "Attribute 'photos' carries at most two entries.", 'invalidValue');
  }
  return photos;
}

/** The public projection exposes only whether this active colleague has published a reference. */
export function photoPresence(person: Pick<UserRecord, 'enabled' | 'photos'>): { hasPhoto?: true } {
  return person.enabled && person.photos.length > 0 ? { hasPhoto: true } : {};
}

/** The small portrait for an avatar, or the directory's first full-sized photo. */
export function preferredPhoto(photos: readonly DirectoryPhoto[]): string | undefined {
  return (photos.find(photo => photo.type === 'thumbnail') ?? photos[0])?.value;
}

const phoneKey = (row: DirectoryPhone) => JSON.stringify([row.type.toLowerCase(), row.value]);
const employmentKey = (row: Employment) =>
  JSON.stringify([row.unitId, row.title, row.employmentType, row.startDate, row.employmentPercentage, row.managerId]);
const EMPLOYMENTS = SCIM.employment + ':employments';
/**
 * The employments of a body or of a patch value: a list, or the one entry by itself. D159: an entry may carry the
 * directory's id for the employment and its mark on the main one. Both decide something, which entry is which and
 * which unit the person acts as, so one Clew cannot read is refused and never left out as a detail is.
 */
function employmentList(value: unknown): Employment[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).flatMap(item => {
    if (item === null || item === undefined) return [];
    const row = asObject(plain(item, EMPLOYMENT_NAMES, 'dropped'), EMPLOYMENTS),
      title = titleOf(row.title),
      employmentType = shown(row.employmentType, EMPLOYMENT_LABEL_LENGTH),
      startDate = checkContract(EmploymentSchema.properties.startDate, row.startDate) ? row.startDate : undefined,
      employmentPercentage = checkContract(EmploymentSchema.properties.employmentPercentage, row.employmentPercentage)
        ? row.employmentPercentage
        : undefined,
      // D147: who the employment reports to, by the id of their User resource. Null or empty is no manager; anything
      // else must be a string, since a manager Clew cannot read would be stored as none while the answer said stored.
      managerId =
        row.managerId === undefined || row.managerId === null || row.managerId === ''
          ? undefined
          : asString(row.managerId, EMPLOYMENTS + '.managerId'),
      externalId = optional(row.externalId, EMPLOYMENTS + '.externalId'),
      primary = row.primary !== undefined && asBoolean(row.primary, EMPLOYMENTS + '.primary');
    if (row.unitId === undefined || row.unitId === '') {
      // An entry that says nothing is left out; a mark alone says nothing of a job.
      if (
        !title &&
        !employmentType &&
        !startDate &&
        employmentPercentage === undefined &&
        !managerId &&
        externalId === undefined
      )
        return [];
      throw new ScimError(
        400,
        `An employment needs a 'unitId': the id of the unit, which is what follows '${UNIT_KEY}' in the externalId of its group. A title that belongs to no unit is sent as the user's 'title'.`,
        'invalidValue',
      );
    }
    return [
      {
        unitId: asString(row.unitId, EMPLOYMENTS + '.unitId'),
        ...(externalId !== undefined ? { externalId } : {}),
        ...(primary ? { primary } : {}),
        ...(title ? { title } : {}),
        ...(employmentType ? { employmentType } : {}),
        ...(startDate ? { startDate } : {}),
        ...(employmentPercentage !== undefined ? { employmentPercentage } : {}),
        ...(managerId ? { managerId } : {}),
      },
    ];
  });
}
/**
 * A person's employments as Clew holds them (D159): those held before (`kept`: none where the list is sent whole)
 * and those one list sends (a body's, or the value of one PATCH operation), in the directory's order with the main
 * one first.
 *
 * Which entry is which. An entry that carries the directory's id is the employment with that id, and one without is
 * told apart by what it says, as before (D114). So an entry that names one already in the list is that employment as
 * it reads now, whole, and stands in its place: an `add` sent again adds nothing, and an `add` of an id the person
 * holds changes that employment, which keeps nothing the entry leaves out. Two entries of one list with one id that
 * say different things are refused, since either could be the employment; the same entry twice is one, and the main
 * one if either says so.
 *
 * Which one is the main one. At most one employment of a list is marked `primary` (RFC 7643 §2.4), and one added so
 * takes the mark from those held (RFC 7644 §3.5.2). The marked one is moved to the front, so that the first entry is
 * the main one for every reader, marked or not: without a mark the directory's order says it, as before (D149). The
 * others keep the order they stand in: the order sent, after those held where the list is added to.
 *
 * Every entry is placed by a key looked up once, and the list stops at the first employment past `DETAIL_LIMIT`: a
 * body of four megabytes holds hundreds of thousands of entries, and a scan of the list for each would hold the
 * process for all of them before the refusal. An entry sent again, or one that changes an employment held, is no
 * further employment, so a list of fifty is still written to.
 */
function employmentsHeld(kept: readonly Employment[], sent: readonly Employment[]): Employment[] {
  const rows: Employment[] = [],
    places = new Map<string, number>(),
    placeOf = (job: Employment) =>
      job.externalId === undefined ? 'says:' + employmentKey(job) : 'id:' + job.externalId,
    // The places this list has written, so that it is told what it says twice from what was held before it.
    written = new Set<number>();
  // What is held is one employment each already. Rows from before the ids could say the same twice, where a detail
  // Clew could not read was left out of one of them: the first of those stands, as it did.
  for (const job of kept) {
    const place = placeOf(job);
    if (!places.has(place)) places.set(place, rows.push(job) - 1);
  }
  for (const job of sent) {
    const place = placeOf(job),
      at = places.get(place);
    if (at === undefined) {
      if (rows.length >= DETAIL_LIMIT) throw pastLimit(EMPLOYMENTS);
      places.set(place, rows.push(job) - 1);
      written.add(rows.length - 1);
    } else if (!written.has(at)) {
      rows[at] = job;
      written.add(at);
    } else if (employmentKey(rows[at]!) !== employmentKey(job))
      throw new ScimError(
        400,
        `Attribute '${EMPLOYMENTS}' carries the externalId '${job.externalId}' on two employments that differ. An externalId names one employment of the person.`,
        'invalidValue',
      );
    else if (job.primary) rows[at] = job;
  }
  const marked = [...written].filter(at => rows[at]!.primary);
  if (marked.length > 1)
    throw new ScimError(
      400,
      `Attribute '${EMPLOYMENTS}' marks more than one employment as 'primary'. A person has one main employment: mark that one, or none and send it first.`,
      'invalidValue',
    );
  const main = marked.length ? marked[0]! : rows.findIndex(job => job.primary);
  if (main < 0) return within(rows, EMPLOYMENTS);
  const unmarked = ({ primary: _primary, ...job }: Employment): Employment => job;
  return within(
    [rows[main]!, ...rows.slice(0, main).map(unmarked), ...rows.slice(main + 1).map(unmarked)],
    EMPLOYMENTS,
  );
}
function extensionEmployments(value: unknown): unknown {
  if (value === undefined || value === null) return [];
  return asObject(plain(value, { employments: true }, 'dropped'), SCIM.employment).employments;
}
/**
 * `employments` named without the extension's URN. Ignored as an attribute Clew does not hold, it would answer that a
 * person's employments were stored while none were; so it is refused, as a bare `parent` is on a unit.
 */
const isBareEmployments = (name: string) => /^employments(?:[.[]|$)/.test(name.trim().toLowerCase());
const bareEmployments = () =>
  beside(new ScimError(400, `Use '${EMPLOYMENTS}' for a person's employments.`, 'invalidPath'));
/**
 * The same in a resource body (POST, PUT), where the list is the `employments` attribute of the extension's object.
 * The path a PATCH takes, `…:User:employments`, is no attribute of a body: read as one Clew does not hold, it
 * answered 200 and emptied the person's list, and it is what the refusal of a bare name pointed a writer at. Both
 * are refused here, with how a body says it.
 */
const isEmploymentsOutsideExtension = (name: string) =>
  isBareEmployments(name) ||
  name
    .trim()
    .toLowerCase()
    .startsWith(SCIM.employment.toLowerCase() + ':');
const employmentsOutsideExtension = () =>
  beside(
    new ScimError(
      400,
      `In a resource body a person's employments are the 'employments' attribute of the object '${SCIM.employment}': {"${SCIM.employment}": {"employments": [...]}}. '${EMPLOYMENTS}' is the path of a PATCH operation.`,
      'invalidSyntax',
    ),
  );
type PersonTitleSource = { title: string | null; employments: readonly Pick<Employment, 'title'>[] };

/**
 * What a person is called at work, as the product shows and searches it: the titles of the employments, each once in
 * the directory's order; the core `title` where no employment carries one (D110, D114).
 */
export function titlesOf(person: PersonTitleSource): string[] {
  const titles = [...new Set(person.employments.flatMap(job => (job.title ? [job.title] : [])))];
  return titles.length ? titles : person.title ? [person.title] : [];
}

export const titleLabelOf = (person: PersonTitleSource): string | null => titlesOf(person).join(', ') || null;
/** A person's employments as far as one unit's list reads them: where each is, what it is called and whom it names. */
export type UnitJob = Pick<Employment, 'unitId' | 'title' | 'managerId'>;
/**
 * What a person is called on one unit, where its people are listed: the titles of their employments on that unit, each
 * once in the directory's order, and the core `title` where none of those carries one. Someone with two employments is
 * a teacher on the school and a leader on the leisure centre, not both on each. Someone with no employment on the unit,
 * placed there by its group or leading it from another, is called what they are called everywhere (`titleLabelOf`).
 */
export function titleOnUnit(person: { title: string | null; employments: readonly UnitJob[] }, unitId: string) {
  const here = person.employments.filter(job => job.unitId === unitId);
  return titleLabelOf(here.length ? { title: person.title, employments: here } : person);
}
/** Whom a person's employments on one unit name as manager, each once in the directory's order, as stored. */
export const managersNamedOnUnit = (employments: readonly UnitJob[], unitId: string): string[] => [
  ...new Set(employments.flatMap(job => (job.unitId === unitId && job.managerId ? [job.managerId] : []))),
];
/**
 * Whom a person reports to on one unit, of `managers`, the people who manage them as the reporting line reads it
 * (`reportingOf`): those the employments on the unit name (`namedHere`). Where they name none of them, because the
 * person has no employment there, it names nobody or it names only somebody deactivated or who names them back, the
 * answer is all of `managers`: that somebody reports to nobody is a fact of the person (D147 item 8), and one unit's
 * list does not say it of a person another employment gives a manager.
 */
export function managersOnUnit(managers: readonly string[], namedHere: readonly string[] = []): string[] {
  const here = managers.filter(id => namedHere.includes(id));
  return here.length ? here : [...managers];
}
const EMPLOYMENT_LABEL_LENGTH = 512;
/**
 * D110: a title is kept as sent, less the space around it and whatever is past 512 characters (counted as characters,
 * so none is cut in half). A control character in it, a line break or the NUL that PostgreSQL cannot hold, becomes a
 * space. An empty one, `null` and a value that is not text all mean the person has none. A title decides nothing, so
 * its value is never a reason to refuse a person or the other changes of the same request. An `add` or `replace` on
 * `title` without a value is another matter: that operation is malformed, and refused as on every path (RFC 7644
 * §3.5.2), except beside a deactivation (D113).
 */
const titleOf = (value: unknown): string | null => shown(value, EMPLOYMENT_LABEL_LENGTH);
/**
 * D113: a deactivation is never refused for what stands beside it. A request that says `active: false` and also
 * carries an attribute Clew cannot take (an address that is gone, a name that is empty, a required attribute removed)
 * deactivates the person and leaves that attribute as it was. Refusing the whole request would keep a leaver active
 * for a mistake about their name. `beside` marks the refusals this applies to: those about one attribute's value.
 */
const required = (path: string) =>
  beside(new ScimError(400, `Attribute '${path}' cannot be removed; Clew requires it.`, 'mutability'));
const besideErrors = new WeakSet<ScimError>();
function beside(error: ScimError) {
  besideErrors.add(error);
  return error;
}
const standsBeside = (error: unknown): error is ScimError =>
  error instanceof ScimError && (error.scimType === 'invalidValue' || besideErrors.has(error));
/** The fields of a request that said `active: false`, for what is asked of the store after the request is read. */
const deactivating = new WeakSet<UserFields>();
export const saysInactive = (fields: UserFields) => deactivating.has(fields);
/**
 * A full user representation (POST, PUT) to the fields Clew holds, with D68's requirements checked by name. `current`
 * is the person a `PUT` replaces: an `externalId` the body leaves out is kept (Okta's update sends none), and so is
 * every required attribute the body gets wrong when it deactivates the person (D113).
 */
export function userFields(body: unknown, current?: UserFields): UserFields {
  const input = asResource(body, USER_NAMES, 'User');
  const enabled = input.active === undefined ? true : asBoolean(input.active, 'active');
  const kept = enabled ? undefined : current;
  const read = <T>(previous: T | undefined, from: () => T): T => {
    try {
      return from();
    } catch (error) {
      if (previous !== undefined && standsBeside(error)) return previous;
      throw error;
    }
  };
  const fields: UserFields = {
    externalId: read(
      kept?.externalId || undefined,
      () => optional(input.externalId, 'externalId') ?? (current?.externalId || need('externalId')),
    ),
    userName: read(kept?.userName || undefined, () => asUserName(input.userName ?? need('userName'), 'userName')),
    name: read(kept?.name || undefined, () => {
      const name = input.name === undefined ? {} : asObject(input.name, 'name'),
        part = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
      return (
        optional(input.displayName, 'displayName') ??
        optional(name.formatted, 'name.formatted') ??
        asString(
          [part(name.givenName), part(name.familyName)].filter(Boolean).join(' ') || need('displayName'),
          'displayName',
        )
      );
    }),
    email: read(kept?.email || undefined, () => {
      const emails = input.emails === undefined ? [] : emailList(input.emails, 'emails');
      return workEmail(emails, true) ?? need('emails');
    }),
    photos: read(kept?.photos, () => directoryPhotos(input.photos)),
    phoneNumbers: read(kept?.phoneNumbers, () =>
      within(distinctEntries(phoneList(input.phoneNumbers), phoneKey), 'phoneNumbers'),
    ),
    employments: read(kept?.employments, () => {
      if (Object.keys(input).some(isEmploymentsOutsideExtension)) throw employmentsOutsideExtension();
      return employmentsHeld([], employmentList(extensionEmployments(input[SCIM.employment])));
    }),
    title: titleOf(input.title),
    enabled,
  };
  if (!enabled) deactivating.add(fields);
  return fields;
}
/**
 * The unit id a `unit:` group's key names; undefined for `unit-manager:` and every other key, one written wrong among
 * them (`readScimGroupKey`), so a group stored with one before D96 is no node of the tree.
 */
export const unitGroupOf = (externalId: string | null | undefined): string | undefined => {
  const key = readScimGroupKey(externalId);
  return key?.prefix === UNIT_KEY ? key.value : undefined;
};
const UNIT_EXTENSION = SCIM.unit.toLowerCase();
/**
 * What a name aims at in the unit extension (D99, D148), without regard to case as a schema URN is: the extension as
 * a whole (its value is an object with `parent`, `identifiers` or both), one of the two attributes, or nothing. A path
 * into the list of identifiers (a filter, a sub-attribute) is `within`: an entry has no id to be picked by, so the list
 * is sent whole, and such a path is refused where it stands rather than ignored as an attribute Clew does not hold.
 */
const unitExtensionTarget = (name: string): 'extension' | 'parent' | 'identifiers' | 'within' | undefined => {
  const key = name.trim().toLowerCase();
  if (key === UNIT_EXTENSION) return 'extension';
  if (key === UNIT_EXTENSION + ':parent') return 'parent';
  if (key === UNIT_EXTENSION + ':identifiers') return 'identifiers';
  return /^identifiers[.[]/.test(key.slice(UNIT_EXTENSION.length + 1)) && key.startsWith(UNIT_EXTENSION + ':')
    ? 'within'
    : undefined;
};
/**
 * A `parent` named without the extension's URN. On any other group it is an attribute Clew does not hold. On a unit
 * group it is refused: ignoring it would answer that a move was stored while the unit stays where it stood. Asked of
 * the group as the request leaves it, so the order of the keys in a body or of the operations in a patch never decides.
 */
const isBareParent = (name: string) => name.trim().toLowerCase() === 'parent';
const bareParent = () => new ScimError(400, `Use '${SCIM.unit}:parent' for the parent of a unit.`, 'invalidPath');
const PARENT = SCIM.unit + ':parent';
const IDENTIFIERS = SCIM.unit + ':identifiers';
/** D148: `identifiers` named without the extension's URN, refused on a unit group for the reason a bare `parent` is. */
const isBareIdentifiers = (name: string) => /^identifiers(?:[.[]|$)/.test(name.trim().toLowerCase());
const bareIdentifiers = () => new ScimError(400, `Use '${IDENTIFIERS}' for the identifiers of a unit.`, 'invalidPath');
const identifiersWhole = (path: string) =>
  new ScimError(
    400,
    `Path '${path}' is not supported: send the whole list of identifiers to '${IDENTIFIERS}'.`,
    'invalidPath',
  );
/**
 * One part of an identifier (D148). It is a key another system is asked by, so it is stored exactly or not at all, as a
 * group's key is (D96): text in composed form (NFC), without space at either end and without a control character.
 * Cleaned instead, it would be stored as another key while the answer said stored. That holds for a part sent
 * decomposed too: composed here, it would no longer be the text the other system holds, and a system that compares
 * the two exactly would find no match. It is refused, and the source sends it composed.
 */
const identifierPart = (value: unknown, name: 'type' | 'value', length: number): string => {
  const path = `${IDENTIFIERS}.${name}`;
  if (value === undefined) need(path);
  const text = asString(value, path);
  if (text !== text.normalize('NFC'))
    throw new ScimError(
      400,
      `Attribute '${path}' needs text in composed form (NFC). It was sent decomposed, and composed by Clew it would be stored as another text than the one sent. The group was not stored.`,
      'invalidValue',
    );
  if (text !== text.trim() || /\p{Cc}/u.test(text) || Array.from(text).length > length)
    throw new ScimError(
      400,
      `Attribute '${path}' needs text of at most ${length} characters, with no space at either end and no control character. The group was not stored.`,
      'invalidValue',
    );
  return text;
};
const identifierKey = (row: UnitIdentifier) => JSON.stringify([row.type, row.value]);
const identifiersWithin = (rows: UnitIdentifier[]): UnitIdentifier[] => {
  if (rows.length > UNIT_IDENTIFIER_LIMIT)
    throw new ScimError(
      400,
      `Attribute '${IDENTIFIERS}' carries at most ${UNIT_IDENTIFIER_LIMIT} entries. The group was not stored.`,
      'invalidValue',
    );
  return rows;
};
/**
 * D148: the identifiers of a body or of a patch value: a list, or the one entry by itself. `null`, and a `null` entry,
 * are no identifier; the same entry twice is kept once, in the order the directory sent them.
 */
export function unitIdentifierList(value: unknown): UnitIdentifier[] {
  if (value === undefined || value === null) return [];
  const rows = (Array.isArray(value) ? value : [value]).flatMap(item => {
    if (item === null || item === undefined) return [];
    const row = asObject(plain(item, IDENTIFIER_NAMES, 'dropped'), IDENTIFIERS);
    return [
      {
        type: identifierPart(row.type, 'type', UNIT_IDENTIFIER_TYPE_LENGTH),
        value: identifierPart(row.value, 'value', UNIT_IDENTIFIER_VALUE_LENGTH),
      },
    ];
  });
  return identifiersWithin(distinctEntries(rows, identifierKey));
}
export const sameIdentifiers = (a: readonly UnitIdentifier[], b: readonly UnitIdentifier[]) =>
  a.length === b.length && a.every((row, i) => identifierKey(row) === identifierKey(b[i]!));
/**
 * The parent a client sent, as a unit id. It is the `externalId` of the parent's `unit:` group, written as exactly as
 * a key is (D96), and text Clew can hold as every stored attribute is (`asString`, naming the parent): a NUL in it once
 * reached PostgreSQL in the parent's lookup and answered 500. null, or nothing, makes the unit a root.
 */
export function parentUnitOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const sent = asString(value, PARENT),
    id = unitGroupOf(sent);
  if (id === undefined)
    throw new ScimError(
      400,
      `The parent '${sent}' must be the externalId of the unit group above, '${UNIT_KEY}<unitId>' (D99). The group was not stored.`,
      'invalidValue',
    );
  return id;
}
/**
 * The extension's object, whose attributes are read without regard to case, as every attribute name is. What it
 * answers is what the object says: `parent` and `identifiers` are each absent when the object leaves them out.
 *
 * In a body the object is the whole of it, so the caller reads an absent `parent` as a root and absent `identifiers`
 * as none. In a patch's `add` or `replace` (`op`) only what the object names is set (RFC 7644 §3.5.2: the
 * sub-attributes given), and an object that names neither is an operation without a value: read as no parent, it once
 * made a unit a root with a 200. `parent: null` is the way to make a unit a root, `identifiers: null` the way to take
 * its identifiers away, and `null` for the object both.
 */
const unitExtension = (
  value: unknown,
  path: string | undefined,
  op?: 'add' | 'replace',
): { parent?: string | null; identifiers?: UnitIdentifier[] | null } => {
  if (value === undefined || value === null) return { parent: null, identifiers: null };
  const extension = asObject(value, path),
    named = (attribute: string) => Object.keys(extension).find(key => key.toLowerCase() === attribute),
    parent = named('parent'),
    identifiers = named('identifiers');
  if (parent === undefined && identifiers === undefined && op)
    throw new ScimError(
      400,
      `Operation '${op}' on '${path ?? SCIM.unit}' requires a value for 'parent' or 'identifiers'.`,
      'invalidValue',
    );
  return {
    ...(parent !== undefined ? { parent: parentUnitOf(extension[parent]) } : {}),
    ...(identifiers !== undefined
      ? { identifiers: extension[identifiers] === null ? null : unitIdentifierList(extension[identifiers]) }
      : {}),
  };
};
/** The ids a `members` value names: a list of objects with a `value`, or of the ids themselves. */
const memberIds = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value === undefined ? [] : [value])
    .filter(member => member !== null)
    .map(member =>
      asString(
        member && typeof member === 'object'
          ? (plain(member, MEMBER_NAMES, 'dropped') as { value?: unknown }).value
          : member,
        'members.value',
      ),
    );
/**
 * A full group representation (POST, PUT) to the fields Clew holds. `current` is the group a `PUT` replaces: an
 * `externalId` the body leaves out, sends as `null` or sends empty is the one Clew holds, for every group as for a user
 * (D113 rule 3). Read as no key, it once took a unit's key, and the grants and mappings it gave, away with a 200; only a
 * `PATCH` that removes the key or sets it to `null` takes it away. Clew requires the key at creation so the provisioner
 * can recover the group's id by filtering on its source key if it loses the response.
 */
export function groupFields(body: unknown, current?: Pick<GroupFields, 'externalId'>): GroupFields {
  const input = asResource(body, GROUP_NAMES, 'Group');
  const externalId = optional(input.externalId, 'externalId') ?? (current ? current.externalId : need('externalId'));
  if (unitGroupOf(externalId) !== undefined) {
    if (Object.keys(input).some(isBareParent)) throw bareParent();
    if (Object.keys(input).some(isBareIdentifiers)) throw bareIdentifiers();
  }
  const extension = Object.entries(input).find(([name]) => unitExtensionTarget(name) === 'extension'),
    said = unitExtension(extension?.[1], SCIM.unit);
  return {
    externalId,
    label: asString(input.displayName ?? need('displayName'), 'displayName'),
    parent: said.parent ?? null,
    identifiers: said.identifiers ?? [],
    members: [...new Set(memberIds(input.members))],
  };
}
/**
 * The keys a group's `externalId` may carry, checked at the boundary so a mistake fails where it is made.
 *
 * D93: `protected` is refused until D68's open question, whether Clew may hold that fact at all, is answered. Nothing
 * about it is stored, derived into a context or shown; a client that sends it learns why.
 *
 * D96: a key that is written wrong is refused instead of being stored as a plain group that gives nobody anything:
 * a reserved word in another case (`Unit:skola`, `Position:usk`, `Protected`) or with space in or before it
 * (` unit:skola`, `unit :skola`), `unit:` or `unit-manager:` without a unit id or with space around it, `position:`
 * without a code or with space around it (D108 item 5), and `capability:` with a name outside the closed list. Any
 * other `externalId` is a plain group.
 */
const refusedKey = (detail: string) => new ScimError(400, `${detail} The group was not stored.`, 'invalidValue');
export function assertAcceptedKey(fields: GroupFields): void {
  const key = fields.externalId;
  if (key === null) return;
  const prefix = reservedScimGroupKey(key);
  if (prefix === PROTECTED_KEY)
    throw refusedKey(
      `The key '${PROTECTED_KEY}' is not accepted: Clew has not decided whether it may hold that fact (D93).`,
    );
  if (!prefix) return;
  if (!key.startsWith(prefix)) throw refusedKey(`The key '${key}' must begin with '${prefix}' in lower case (D96).`);
  // Read as everything else in Clew reads a key, so a key accepted here is one that gives what it says.
  const read = readScimGroupKey(key);
  if (!read)
    throw refusedKey(
      `The key '${key}' needs ${prefix === CAPABILITY_KEY ? 'a capability name' : prefix === POSITION_KEY ? 'a position code' : 'a unit id'} directly after '${prefix}' (D96).`,
    );
  if (read.prefix === CAPABILITY_KEY && !isCapability(read.value))
    throw refusedKey(
      `The key '${key}' names no capability of this installation; the capabilities are ${CAPABILITIES.join(', ')} (D96).`,
    );
}
/**
 * D99: where a parent may stand, as far as the group itself says. Only a `unit:` group is a node of the tree, and a
 * unit is not its own parent. Whether the parent exists, and whether it would close a cycle, is asked of the store.
 */
export function assertAcceptedParent(fields: GroupFields): void {
  if (fields.parent === null) return;
  const unit = unitGroupOf(fields.externalId);
  if (unit === undefined)
    throw refusedKey(
      `A parent is carried by a '${UNIT_KEY}' group only; '${fields.externalId ?? fields.label}' is not one (D99).`,
    );
  if (unit === fields.parent) throw refusedKey(`The unit '${unit}' cannot be its own parent (D99).`);
}
/** D148: identifiers say what other systems know a unit by, so only a `unit:` group carries them. */
export function assertAcceptedIdentifiers(fields: GroupFields): void {
  if (fields.identifiers.length && unitGroupOf(fields.externalId) === undefined)
    throw refusedKey(
      `Identifiers are carried by a '${UNIT_KEY}' group only; '${fields.externalId ?? fields.label}' is not one (D148).`,
    );
}
/**
 * Whether placing `unit` under `parent` would close a cycle: true when `unit` is `parent` or stands above it. `above`
 * answers the parent of a unit, undefined or null at a root. A chain longer than any organisation is read as a cycle
 * already stored, so the walk always ends.
 */
export async function closesCycle(
  unit: string,
  parent: string,
  above: (unitId: string) => Promise<string | null | undefined>,
): Promise<boolean> {
  let at: string | null | undefined = parent;
  for (let hops = 0; at; hops++) {
    if (at === unit || hops > 256) return true;
    at = await above(at);
  }
  return false;
}
/**
 * `attribute eq "value"` on one of `attributes`, the one filter shape D68 requires; anything else is `invalidFilter`.
 * The attribute may carry its schema's URN (RFC 7644 §3.4.2.2), and the value is a JSON string, escapes included.
 */
export function parseFilter(
  filter: string | undefined,
  attributes: readonly string[],
): { attribute: string; value: string } | undefined {
  if (filter === undefined || filter.trim() === '') return undefined;
  const refused = () =>
    new ScimError(400, `Only '<attribute> eq "value"' on ${attributes.join(', ')} is supported.`, 'invalidFilter');
  const match = /^\s*(?:urn:[A-Za-z0-9:._-]+:)?([A-Za-z][A-Za-z0-9_]*)\s+eq\s+("(?:[^"\\]|\\.)*")\s*$/i.exec(filter);
  const attribute = match && attributes.find(a => a.toLowerCase() === match[1]!.toLowerCase());
  if (!match || !attribute) throw refused();
  let value: unknown;
  try {
    value = JSON.parse(match[2]!);
  } catch {
    throw refused();
  }
  if (typeof value !== 'string') throw refused();
  // Nothing stored holds a NUL (`asString`), and PostgreSQL refuses one in a comparison too: say so here.
  if (value.includes('\u0000'))
    throw new ScimError(400, 'A filter value cannot hold a NUL character.', 'invalidFilter');
  return { attribute, value };
}
/** A filter on users. A `userName` is matched in the NFC form it is stored in, so a name sent decomposed is found. */
export function userFilter(filter: string | undefined) {
  const parsed = parseFilter(filter, ['userName', 'externalId']) as
    { attribute: 'userName' | 'externalId'; value: string } | undefined;
  return parsed?.attribute === 'userName' ? { ...parsed, value: userNameForm(parsed.value) } : parsed;
}
/** A page cannot start past what PostgreSQL takes as an offset; nothing is that far in. */
const LAST_START = 2_147_483_647;
/** `startIndex` is 1-based and `count` is capped (RFC 7644 §3.4.2.4); a missing or broken value takes the default. */
export function pageOf(query: { startIndex?: string; count?: string }) {
  const startIndex = Math.min(LAST_START, Math.max(1, Number.parseInt(query.startIndex ?? '1', 10) || 1)),
    asked = Number.parseInt(query.count ?? '', 10),
    // A negative count reads as zero (the standard); one that is no number at all takes the default.
    count = Number.isNaN(asked) ? SCIM_MAX_RESULTS : Math.min(SCIM_MAX_RESULTS, Math.max(0, asked));
  return { startIndex, count };
}
/**
 * `attributes` and `excludedAttributes` (RFC 7644 §3.4.2.5, §3.9) on a resource this server answers: the first keeps
 * only what it names, the second drops what it names, and `schemas` and `id` are always returned. A name may carry the
 * core schema's URN and a sub-attribute (`members.value`, `name.formatted`), and is matched without regard to case.
 * The result is typed as the whole resource: a caller that projects serialises it and reads nothing back from it.
 */
export interface Projection {
  attributes?: string;
  excludedAttributes?: string;
}
const ALWAYS_RETURNED = new Set(['schemas', 'id']);
const projectionPaths = (list: string | undefined) =>
  (list ?? '')
    .split(',')
    .map(name =>
      name
        .trim()
        .toLowerCase()
        .replace(/^urn:ietf:params:scim:schemas:core:2\.0:(user|group):/, ''),
    )
    .filter(Boolean)
    .map(name => {
      // The unit extension (D99) is named by its URN, which has a dot of its own ('2.0'): the URN is the attribute, and
      // what follows it the sub-attribute.
      for (const urn of [UNIT_EXTENSION, employmentUrn])
        if (name === urn || name.startsWith(urn + ':'))
          return { top: urn, sub: name.slice(urn.length + 1) || undefined };
      const [top, ...sub] = name.split('.');
      return { top: top!, sub: sub.join('.') || undefined };
    });
/** One attribute's value with only, or without, the named sub-attributes; a multi-valued one is narrowed per element. */
const narrow = (value: unknown, subs: readonly string[], keep: boolean): unknown => {
  if (Array.isArray(value)) return value.map(v => narrow(v, subs, keep));
  if (!value || typeof value !== 'object') return value;
  const projected: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const name = key.toLowerCase();
    const children = subs.filter(path => path.startsWith(name + '.')).map(path => path.slice(name.length + 1));
    if (subs.includes(name)) {
      if (keep) projected[key] = entry;
    } else if (children.length) projected[key] = narrow(entry, children, keep);
    else if (!keep) projected[key] = entry;
  }
  return projected;
};
export function project<T extends object>(resource: T, projection: Projection = {}): T {
  const wanted = projectionPaths(projection.attributes),
    excluded = projectionPaths(projection.excludedAttributes);
  if (!wanted.length && !excluded.length) return resource;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(resource)) {
    const k = key.toLowerCase();
    if (ALWAYS_RETURNED.has(k)) {
      out[key] = value;
      continue;
    }
    let kept: unknown = value;
    if (wanted.length) {
      const named = wanted.filter(p => p.top === k);
      if (!named.length) continue;
      // The whole attribute when it is named without a sub-attribute; else only the sub-attributes named.
      if (named.every(p => p.sub))
        kept = narrow(
          value,
          named.map(p => p.sub!),
          true,
        );
    }
    const dropped = excluded.filter(p => p.top === k);
    if (dropped.some(p => !p.sub)) continue;
    if (dropped.length)
      kept = narrow(
        kept,
        dropped.map(p => p.sub!),
        false,
      );
    out[key] = kept;
  }
  // An extension that was projected out is not one of the resource's schemas any more.
  if (Array.isArray(out.schemas))
    out.schemas = out.schemas.filter(urn => !Object.hasOwn(resource, urn) || Object.hasOwn(out, urn));
  return out as T;
}
/** Whether a projection leaves `attribute` out entirely, so the query that would fill it need not run. */
export function leavesOut(projection: Projection | undefined, attribute: string): boolean {
  const name = attribute.toLowerCase(),
    wanted = projectionPaths(projection?.attributes),
    excluded = projectionPaths(projection?.excludedAttributes);
  return (wanted.length > 0 && !wanted.some(p => p.top === name)) || excluded.some(p => p.top === name && !p.sub);
}
/** The most operations one patch carries. A group of ten thousand members is replaced with one. */
export const SCIM_MAX_OPERATIONS = 500;
/**
 * A PatchOp message (RFC 7644 §3.5.2) to its operations. The envelope's own names are read without regard to case, as
 * every attribute name is: `value` spelled `Value` once read as no value at all, and emptied a group.
 */
export function patchOperations(body: unknown): ScimPatchOperation[] {
  const message = plain(body, PATCH_NAMES, 'kept'),
    operations = message && typeof message === 'object' ? (message as { Operations?: unknown }).Operations : undefined;
  if (!Array.isArray(operations) || !operations.length || operations.length > SCIM_MAX_OPERATIONS)
    throw new ScimError(
      400,
      `A PatchOp body carries between 1 and ${SCIM_MAX_OPERATIONS} Operations.`,
      'invalidSyntax',
    );
  return operations.map(operation => {
    const { op, path, value } = (operation ?? {}) as { op?: unknown; path?: unknown; value?: unknown };
    if (typeof op !== 'string') throw new ScimError(400, 'A patch operation needs an op.', 'invalidSyntax');
    if (path !== undefined && path !== null && typeof path !== 'string')
      throw new ScimError(400, 'A patch path is a string.', 'invalidPath');
    // The envelope's names stop at `value`, so `plain` never looks into it, and applying a path-less value recurses
    // once for every level that nests the core schema's URN. A value is held to the depth of a resource (ID-10).
    if (nestsTooDeep(value)) throw tooDeep();
    return { op, ...(typeof path === 'string' && path.trim() ? { path } : {}), value };
  });
}
const opOf = (operation: ScimPatchOperation) => {
  const op = operation.op.trim().toLowerCase();
  if (op !== 'add' && op !== 'replace' && op !== 'remove')
    throw new ScimError(400, `Unknown patch operation '${operation.op}'.`, 'invalidSyntax');
  return op;
};
type Resource = 'user' | 'group';
const CORE_URN: Record<Resource, RegExp> = {
  user: /^urn:ietf:params:scim:schemas:core:2\.0:user:/i,
  group: /^urn:ietf:params:scim:schemas:core:2\.0:group:/i,
};
/** A path without the core schema's URN, as it was sent: a filter in it may carry an id, whose case matters. */
const corePath = (path: string, resource: Resource) => path.trim().replace(CORE_URN[resource], '');
/** The same in lower case, to match on: `urn:…:User:displayName` and `displayName` are one attribute. */
const coreKey = (path: string, resource: Resource) => corePath(path, resource).toLowerCase();
/**
 * What only the server writes: `id`, `schemas` and `meta` on every resource, and a user's `groups`, since a membership
 * is changed on the group. Asked in one place so a `replace` and a `remove` agree.
 */
const isReadOnly = (key: string, resource: Resource) =>
  key === 'schemas' ||
  key === 'id' ||
  key === 'meta' ||
  key.startsWith('meta.') ||
  (resource === 'user' && key === 'groups');
const readOnly = (path: string) => new ScimError(400, `Attribute '${path}' is read-only.`, 'mutability');
/**
 * A read-only attribute in a path-less value. Such a value is the resource as the client holds it, so what it repeats
 * of `id`, `schemas` and `meta` is ignored, as a `PUT` ignores it (RFC 7644 §3.5.1; Okta sends the id with every
 * path-less patch). An `id` that names another resource is a mistake about which one is being changed, and refused.
 */
const repeated = (key: string, value: unknown, id: string | undefined) => {
  if (key === 'id' && id !== undefined && value !== id)
    throw new ScimError(400, "Attribute 'id' is read-only and names another resource than the address.", 'mutability');
};
/**
 * What a path under `emails` aims at. Clew holds one address, the work one, so:
 * - `emails`, `emails.value`, and a filter that picks the work address (`type eq "work"`, `primary eq true`, or both)
 *   are that address;
 * - a filter that names another type (`type eq "home"`) is an address Clew does not hold, which is nothing to change;
 * - any other filter is one this server cannot evaluate, and is refused: read as the one address, it once replaced it
 *   with another.
 * `sub` is the sub-attribute after the filter; without one the value is the address as an object.
 */
const emailTarget = (key: string, path: string): { held: boolean; sub: string | undefined } | undefined => {
  const match = /^emails(?:\[(.*)\])?(?:\.([a-z$]+))?$/.exec(key);
  if (!match) return undefined;
  const [, filter, sub] = match;
  if (filter === undefined) return { held: true, sub };
  if (
    /^\s*(type\s+eq\s+"work"(\s+and\s+primary\s+eq\s+true)?|primary\s+eq\s+true(\s+and\s+type\s+eq\s+"work")?)\s*$/.test(
      filter,
    )
  )
    return { held: true, sub };
  if (/^\s*type\s+eq\s+"[^"]*"(\s+and\s+primary\s+eq\s+(true|false))?\s*$/.test(filter)) return { held: false, sub };
  throw beside(
    new ScimError(
      400,
      `Path '${path}' is not supported: Clew holds one address, reached as emails[type eq "work"].value.`,
      'invalidPath',
    ),
  );
};
/**
 * A path under `phoneNumbers`: the list, or the numbers a filter picks, by type (every number of that category) or by
 * value (across categories). Clew holds a type and a value. A client can qualify a single match with `primary`,
 * but Clew has no primary flag to distinguish multiple matches. Other sub-attributes have nothing to update.
 */
function patchPhones(next: UserFields, path: string, op: 'add' | 'replace' | 'remove', value?: unknown) {
  const target = corePath(path, 'user');
  const store = (rows: DirectoryPhone[]) => {
    next.phoneNumbers = within(distinctEntries(rows, phoneKey), 'phoneNumbers');
  };
  if (target.toLowerCase() === 'phonenumbers')
    return store(op === 'remove' ? [] : [...(op === 'add' ? next.phoneNumbers : []), ...phoneList(value)]);
  const match =
    /^phonenumbers\[\s*(type|value)\s+eq\s+("(?:[^"\\]|\\.)*")(?:\s+and\s+primary\s+eq\s+(true|false))?\s*\](?:\.([a-z$]+))?$/i.exec(
      target,
    );
  let filter: unknown;
  try {
    filter = match && JSON.parse(match[2]!);
  } catch {
    filter = undefined;
  }
  if (!match || typeof filter !== 'string')
    throw beside(
      new ScimError(
        400,
        `Path '${path}' is not supported: use 'phoneNumbers', phoneNumbers[type eq "<type>"] or phoneNumbers[value eq "<number>"], with '.value' or '.type' after a filter.`,
        'invalidPath',
      ),
    );
  const picked = filter,
    byType = match[1]!.toLowerCase() === 'type',
    matches = (row: DirectoryPhone) =>
      byType ? row.type.toLowerCase() === picked.toLowerCase() : row.value === picked,
    rows = next.phoneNumbers,
    others = rows.filter(row => !matches(row)),
    matchCount = rows.length - others.length,
    sub = match[4]?.toLowerCase();
  if (sub !== undefined && sub !== 'value' && sub !== 'type') return;
  if (match[3] !== undefined && matchCount > 1)
    throw beside(
      new ScimError(
        400,
        `Path '${path}' matches multiple numbers. Replace the complete phoneNumbers list to select the intended number.`,
        'invalidPath',
      ),
    );
  const noTarget = () => beside(new ScimError(400, `No phone number matches the filter of '${path}'.`, 'noTarget'));
  if (sub === 'type') {
    // A type taken away, or set to nothing readable, leaves the number in the category for those without one.
    if (op !== 'remove' && matchCount === 0) throw noTarget();
    const type = op === 'remove' ? 'other' : phoneType(value);
    return store(rows.map(row => (matches(row) ? { ...row, type } : row)));
  }
  if (op === 'remove') return store(others);
  if (sub === 'value') {
    const number = phoneValue(value);
    if (!number) return store(others);
    if (matchCount > 0) return store(rows.map(row => (matches(row) ? { ...row, value: number } : row)));
    // Entra adds a person's first number of a type as `phoneNumbers[type eq "mobile"].value`.
    if (byType) return store([...rows, { type: phoneType(picked), value: number }]);
    throw noTarget();
  }
  if (op === 'replace' && !byType && matchCount === 0) throw noTarget();
  store([...(op === 'add' ? rows : others), ...phoneList(value, byType ? picked : undefined)]);
}
const employmentUrn = SCIM.employment.toLowerCase();
/**
 * The employments are replaced, added to or taken away as a list: no path picks one entry, also where the entries
 * carry the directory's id (D159), which an `add` reads (`employmentsHeld`). Named by the extension, the value is the
 * extension's object, whose one attribute is read without regard to case: `null` there takes the list away, as it does
 * by the attribute's own path, and an object that leaves the attribute out is an operation without a value (RFC 7644
 * §3.5.2), which once emptied the list with a 200.
 */
function patchEmployment(
  next: UserFields,
  key: string,
  path: string,
  op: 'add' | 'replace' | 'remove',
  value?: unknown,
) {
  if (key !== employmentUrn && key !== employmentUrn + ':employments')
    throw beside(
      new ScimError(
        400,
        `Path '${path}' is not supported: send the whole list of employments to '${EMPLOYMENTS}'.`,
        'invalidPath',
      ),
    );
  let list = value;
  if (op !== 'remove' && key === employmentUrn) {
    const extension = asObject(plain(value, { employments: true }, 'kept'), path);
    if (!Object.hasOwn(extension, 'employments')) throw noValue(op, path, 'employments');
    list = extension.employments;
  }
  const sent = op === 'remove' || list === null ? [] : employmentList(list);
  next.employments = employmentsHeld(op === 'add' && list !== null ? next.employments : [], sent);
}
/** Only whole-list edits are supported for photos. Refuse a selector instead of clearing or replacing the wrong image. */
function targetsPhotos(key: string): boolean {
  if (key.startsWith('photos[') || key.startsWith('photos.'))
    throw beside(new ScimError(400, "Send the complete list to 'photos' to change a profile photo.", 'invalidPath'));
  return key === 'photos';
}
const isPhonePath = (key: string) =>
  key === 'phonenumbers' || key.startsWith('phonenumbers[') || key.startsWith('phonenumbers.');
/**
 * A `remove` of a whole list (the numbers, or the employments, by any of the names they go by) takes the whole list
 * away. One that carries a value reads like a removal of the entries it names, as on a group's `members`, and taking
 * the whole list instead once answered 200; so it is refused, with the way to say it. A filtered `remove` of numbers
 * takes what its filter names. About one operation's value, so beside a deactivation it waits (D113).
 */
function removedWithValue(key: string, path: string): ScimError | undefined {
  if (key === 'photos')
    return new ScimError(
      400,
      "Operation 'remove' on 'photos' takes no value and clears all profile photos.",
      'invalidValue',
    );
  if (key === 'phonenumbers')
    return new ScimError(
      400,
      `Operation 'remove' on '${path}' takes no value: it takes away every number. To take away one number, remove phoneNumbers[value eq "<number>"]; to set the list, replace 'phoneNumbers'.`,
      'invalidValue',
    );
  if (key === employmentUrn || key === employmentUrn + ':employments')
    return new ScimError(
      400,
      `Operation 'remove' on '${path}' takes no value: it takes away every employment. To change the list, replace '${EMPLOYMENTS}' with the employments that remain.`,
      'invalidValue',
    );
  return undefined;
}
/** Removal of other user attributes. A required value (D68) is refused and the optional title (D110) is cleared. */
const userRemoval = (key: string, path: string): 'required' | 'readOnly' | 'title' | 'notHeld' => {
  if (isReadOnly(key, 'user')) return 'readOnly';
  if (key === 'title') return 'title';
  if (['username', 'externalid', 'displayname', 'active', 'name', 'name.formatted'].includes(key)) return 'required';
  const email = emailTarget(key, path);
  // A sub-attribute Clew does not hold (`emails[…].display`) is nothing to remove; the address or its value is.
  return email?.held && (email.sub === undefined || email.sub === 'value') ? 'required' : 'notHeld';
};
const USER_URN = SCIM.user.toLowerCase(),
  GROUP_URN = SCIM.group.toLowerCase();
/**
 * PATCH on a user (RFC 7644 §3.5.2), as the clients Clew expects send it: a path per operation, or one operation
 * without a path whose value is an object of attributes (Entra, Okta), which may itself hold the core schema's URN as
 * a key. An attribute Clew does not hold is accepted and ignored whatever the operation; one it requires cannot be
 * taken away. `id` is the resource's own, for a path-less value that repeats it.
 *
 * D113: when the patch says `active: false`, what it gets wrong about another attribute is left as it was and the
 * person is deactivated. Entra sends the emptied mailbox of a leaver beside the deactivation.
 */
export function applyUserPatch(
  current: UserFields,
  operations: readonly ScimPatchOperation[],
  id?: string,
): UserFields {
  let next = { ...current },
    deactivates = false;
  const wrong: ScimError[] = [];
  const unset = (key: string, path: string) => {
    if (targetsPhotos(key)) {
      next.photos = [];
      return;
    }
    if (isPhonePath(key)) return patchPhones(next, path, 'remove');
    if (key === employmentUrn || key.startsWith(employmentUrn + ':')) return patchEmployment(next, key, path, 'remove');
    if (isBareEmployments(key)) throw bareEmployments();
    const aim = userRemoval(key, path);
    if (aim === 'readOnly') throw readOnly(path);
    if (aim === 'required') throw required(path);
    if (aim === 'title') next.title = null;
  };
  const set = (path: string, value: unknown, op: 'add' | 'replace', pathless: boolean) => {
    const key = coreKey(path, 'user');
    if (value === undefined) throw noValue(op, path);
    // RFC 7643 §2.5: a value of `null` is the attribute taken away.
    if (value === null) {
      if (pathless && isReadOnly(key, 'user')) return;
      return unset(key, path);
    }
    if (pathless && (key === USER_URN || key === USER_URN + ':')) {
      for (const [name, inner] of Object.entries(asObject(value, path))) attempt(() => set(name, inner, op, true));
      return;
    }
    if (targetsPhotos(key)) {
      next.photos = directoryPhotos(value, op === 'add' ? next.photos : []);
      return;
    }
    if (isPhonePath(key)) return patchPhones(next, path, op, value);
    if (key === employmentUrn || key.startsWith(employmentUrn + ':'))
      return patchEmployment(next, key, path, op, value);
    if (isBareEmployments(key)) throw bareEmployments();
    const email = emailTarget(key, path);
    if (key === 'username') next.userName = asUserName(value, path);
    else if (key === 'externalid') next.externalId = asString(value, path);
    else if (key === 'displayname' || key === 'name.formatted') next.name = asString(value, path);
    else if (key === 'active') {
      next.enabled = asBoolean(value, path);
      deactivates = !next.enabled;
    } else if (key === 'title') next.title = titleOf(value);
    else if (email) {
      if (!email.held || (email.sub !== undefined && email.sub !== 'value')) return;
      if (email.sub === 'value') next.email = asString(value, path);
      else {
        const sent = emailList(value, path),
          // A filter that picked the work address has said which one it is; a list says it by type. `replace` on
          // `emails` gives the whole list, as a body does; `add` appends (RFC 7644 §3.5.2.1), and an address of another
          // type is then beside the one Clew holds and changes nothing.
          work = workEmail(sent, key === 'emails' && op === 'replace');
        if (work !== undefined) next.email = work;
        else if (key !== 'emails' && sent.length)
          throw new ScimError(
            400,
            `Path '${path}' names the work address, and the value says it is of another type. It was not stored.`,
            'invalidValue',
          );
        else if (!sent.length) need('emails');
      }
    } else if (key === 'name') {
      // Given and family names are not held: a name object sets the name only through `formatted`, as the paths do.
      const formatted = asObject(plain(value, NAME_NAMES, 'dropped'), path).formatted;
      if (formatted !== undefined) next.name = asString(formatted, 'name.formatted');
    } else if (isReadOnly(key, 'user')) {
      if (!pathless) throw readOnly(path);
      repeated(key, value, id);
    }
    /* `name.givenName`, an extension or any other attribute Clew does not hold is accepted and ignored, as the standard asks */
  };
  /** One change; a refusal about its value waits until it is known whether the patch deactivates the person. */
  function attempt(change: () => void) {
    try {
      change();
    } catch (error) {
      if (!standsBeside(error)) throw error;
      wrong.push(error);
    }
  }
  for (const operation of operations) {
    const op = opOf(operation),
      { path, value } = operation;
    if (op === 'remove') {
      if (!path) throw new ScimError(400, 'A remove operation needs a path.', 'noTarget');
      attempt(() => {
        const key = coreKey(path, 'user'),
          refused = value === undefined || value === null ? undefined : removedWithValue(key, path);
        if (refused) throw refused;
        unset(key, path);
      });
    } else if (path) attempt(() => set(path, value, op, false));
    else
      // Read inside `attempt`, as the nested form is: a path-less value that is missing or no object is about that
      // operation's value, and once kept a leaver active by refusing the deactivation beside it (D113).
      attempt(() => {
        if (value === undefined) throw noValue(op, undefined);
        for (const [key, inner] of Object.entries(asObject(value, undefined))) attempt(() => set(key, inner, op, true));
      });
  }
  if (wrong.length && !deactivates) throw wrong[0];
  if (deactivates) deactivating.add(next);
  return next;
}
/**
 * PATCH on a group: `members` added, removed (by path filter or by value list) or replaced; the name and external id
 * replaced; the external id removed; the unit extension's `parent` set or removed (D99) and its `identifiers` set,
 * added to or removed as a list (D148), each by its schema-qualified path or in the extension's object. A group whose
 * key stops being a `unit:` key stops being a node, so the parent and the identifiers it had go with the key; what the
 * patch itself names is kept, and refused where it stands. Anything else is not held and is ignored, a read-only
 * attribute as for a user.
 */
export function applyGroupPatch(
  current: GroupFields,
  operations: readonly ScimPatchOperation[],
  id?: string,
): GroupFields {
  let members = new Set(current.members),
    next = { ...current },
    placed = false,
    identified = false,
    bare: 'parent' | 'identifiers' | undefined;
  /** D148: the list is replaced, or added to as a list; an entry has no id, so there is nothing else to aim at. */
  const setIdentifiers = (sent: UnitIdentifier[], op: 'add' | 'replace', cleared: boolean) => {
    next.identifiers =
      op === 'add' && !cleared
        ? identifiersWithin(distinctEntries([...next.identifiers, ...sent], identifierKey))
        : sent;
    identified = true;
  };
  /** `add` and `replace` on `members` say who: with `null`, a `replace` would empty the group. */
  const named = (value: unknown, path: string) => {
    if (value === null)
      throw new ScimError(
        400,
        `Path '${path}' needs a value: the members to set. To take everyone out, remove 'members'.`,
        'invalidValue',
      );
    return memberIds(value);
  };
  const setAttribute = (path: string, value: unknown, op: 'add' | 'replace', pathless: boolean) => {
    if (value === undefined) throw noValue(op, path);
    const key = coreKey(path, 'group'),
      extension = unitExtensionTarget(path);
    if (isBareParent(key)) bare ??= 'parent';
    else if (isBareIdentifiers(key)) bare ??= 'identifiers';
    else if (extension === 'within') throw identifiersWhole(path);
    else if (extension === 'parent') {
      next.parent = parentUnitOf(value);
      placed = true;
    } else if (extension === 'identifiers') setIdentifiers(unitIdentifierList(value), op, value === null);
    else if (extension) {
      const said = unitExtension(value, path, op);
      if (said.parent !== undefined) {
        next.parent = said.parent;
        placed = true;
      }
      // `null`, for the list or for the whole extension, takes the identifiers away whatever the operation.
      if (said.identifiers !== undefined) setIdentifiers(said.identifiers ?? [], op, said.identifiers === null);
    } else if (pathless && (key === GROUP_URN || key === GROUP_URN + ':')) {
      for (const [name, inner] of Object.entries(asObject(value, path))) setAttribute(name, inner, op, true);
    } else if (key === 'members') {
      if (op === 'add') for (const member of named(value, path)) members.add(member);
      else members = new Set(named(value, path));
    } else if (key === 'displayname') {
      if (value === null) throw required(path);
      next.label = asString(value, path);
    } else if (key === 'externalid') next.externalId = value === null ? null : asString(value, path);
    else if (isReadOnly(key, 'group')) {
      if (!pathless) throw readOnly(path);
      repeated(key, value, id);
    }
  };
  for (const operation of operations) {
    const op = opOf(operation),
      path = operation.path && corePath(operation.path, 'group'),
      key = path?.toLowerCase();
    // RFC 7644 §3.5.2: the value of an `add` or `replace` is checked before any branch reads it, a path-less one's too.
    if (op !== 'remove' && operation.value === undefined) throw noValue(op, operation.path);
    if (path && key?.startsWith('members') && key !== 'members') {
      // Matched on the path as it was sent: the attribute's case does not matter, the id's does. Any other path under
      // `members` is one this server cannot evaluate, and saying so is the only honest answer: accepted and ignored,
      // it told a provisioner that a manager had been taken out of a group they were still in. A quoted id that is
      // not a JSON string (an escape such as `\x`) matches nothing, as in the phone filter, and is refused the same
      // way: parsed unguarded, it once threw past every SCIM answer and came back as a 500.
      const filtered = /^members\[\s*value\s+eq\s+("(?:[^"\\]|\\.)*")\s*\]$/i.exec(path);
      let member: unknown;
      try {
        member = filtered && JSON.parse(filtered[1]!);
      } catch {
        member = undefined;
      }
      if (typeof member !== 'string')
        throw new ScimError(
          400,
          `Path '${path}' is not supported: use 'members' with a list of values, or members[value eq "<id>"] to remove one.`,
          'invalidPath',
        );
      if (op !== 'remove') throw new ScimError(400, `Path '${path}' supports remove only.`, 'invalidPath');
      members.delete(asString(member, 'members.value'));
      continue;
    }
    if (op === 'remove') {
      if (!path || !key) throw new ScimError(400, 'A remove operation needs a path.', 'noTarget');
      if (key === 'members') {
        if (operation.value === undefined || operation.value === null) members.clear();
        else for (const member of memberIds(operation.value)) members.delete(member);
      } else if (isBareParent(key)) bare ??= 'parent';
      else if (isBareIdentifiers(key)) bare ??= 'identifiers';
      else if (unitExtensionTarget(path)) {
        const target = unitExtensionTarget(path);
        if (target === 'within') throw identifiersWhole(path);
        // An entry has no id to be removed by: the list is cleared, or sent again as what remains.
        if (target === 'identifiers' && operation.value !== undefined && operation.value !== null)
          throw new ScimError(
            400,
            `A remove on '${path}' takes no value: it clears the list. To take one identifier away, replace the list with those that remain.`,
            'invalidValue',
          );
        // The whole extension is removed whole or not at all: a value would be read as "take this away", and what the
        // operation does is make the unit a root and clear every identifier.
        if (target === 'extension' && operation.value !== undefined && operation.value !== null)
          throw new ScimError(
            400,
            `A remove on '${path}' takes no value: it makes the unit a root and clears its identifiers. To take one identifier away, replace '${path}:identifiers' with those that remain.`,
            'invalidValue',
          );
        if (target !== 'identifiers') next.parent = null;
        if (target !== 'parent') {
          next.identifiers = [];
          identified = true;
        }
      } else if (key === 'externalid') next.externalId = null;
      else if (key === 'displayname') throw required(path);
      else if (isReadOnly(key, 'group')) throw readOnly(path);
      continue;
    }
    if (path) setAttribute(path, operation.value, op, false);
    else
      for (const [name, value] of Object.entries(asObject(operation.value, undefined)))
        setAttribute(name, value, op, true);
  }
  if (bare && unitGroupOf(next.externalId) !== undefined) throw bare === 'parent' ? bareParent() : bareIdentifiers();
  if (unitGroupOf(next.externalId) === undefined) {
    if (!placed) next.parent = null;
    if (!identified) next.identifiers = [];
  }
  return { ...next, members: [...members] };
}
export function userResource(
  record: UserRecord,
  groups: ReadonlyArray<{ id: string; label: string }>,
  base: string,
): ScimUser {
  return {
    schemas: record.employments.length ? [SCIM.user, SCIM.employment] : [SCIM.user],
    ...(record.employments.length ? { [SCIM.employment]: { employments: record.employments } } : {}),
    id: record.id,
    ...(record.externalId ? { externalId: record.externalId } : {}),
    userName: record.userName ?? record.id,
    displayName: record.name,
    name: { formatted: record.name },
    emails: record.email ? [{ value: record.email, type: 'work', primary: true }] : [],
    ...(record.photos.length ? { photos: record.photos } : {}),
    ...(record.phoneNumbers.length ? { phoneNumbers: record.phoneNumbers } : {}),
    ...(record.title ? { title: record.title } : {}),
    active: record.enabled,
    groups: groups.map(g => ({ value: g.id, display: g.label, $ref: `${base}/Groups/${g.id}` })),
    meta: {
      resourceType: 'User',
      created: record.createdAt,
      lastModified: record.updatedAt,
      location: `${base}/Users/${record.id}`,
    },
  };
}
export function groupResource(
  record: GroupRecord,
  members: ReadonlyArray<{ id: string; name: string }>,
  base: string,
): ScimGroup {
  const unit = record.parentUnitId || record.unitIdentifiers.length;
  return {
    schemas: unit ? [SCIM.group, SCIM.unit] : [SCIM.group],
    id: record.id,
    ...(record.externalId ? { externalId: record.externalId } : {}),
    displayName: record.label,
    members: members.map(m => ({ value: m.id, display: m.name, $ref: `${base}/Users/${m.id}` })),
    ...(unit
      ? {
          [SCIM.unit]: {
            ...(record.parentUnitId ? { parent: UNIT_KEY + record.parentUnitId } : {}),
            ...(record.unitIdentifiers.length ? { identifiers: record.unitIdentifiers } : {}),
          },
        }
      : {}),
    meta: {
      resourceType: 'Group',
      created: record.createdAt,
      lastModified: record.updatedAt,
      location: `${base}/Groups/${record.id}`,
    },
  };
}
/** RFC 7643 §5: what this server supports. Bulk, sorting, ETags and password change are not offered. */
export const serviceProviderConfig = (base: string) => ({
  schemas: [SCIM.serviceProviderConfig],
  documentationUri:
    'https://github.com/etori-ai/clew/blob/main/docs/decisions/D68-people-are-pushed-into-clew-through-standard-scim.md',
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: SCIM_MAX_RESULTS },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: false },
  authenticationSchemes: [
    {
      type: 'oauthbearertoken',
      name: 'Bearer token',
      description: 'A bearer token issued to the provisioner by a Clew administrator.',
      primary: true,
    },
  ],
  meta: { resourceType: 'ServiceProviderConfig', location: `${base}/ServiceProviderConfig` },
});
export const resourceTypes = (base: string) => [
  {
    schemas: [SCIM.resourceType],
    id: 'User',
    name: 'User',
    endpoint: '/Users',
    description: 'A person who may sign in to Clew.',
    schema: SCIM.user,
    schemaExtensions: [{ schema: SCIM.employment, required: false }],
    meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/User` },
  },
  {
    schemas: [SCIM.resourceType],
    id: 'Group',
    name: 'Group',
    endpoint: '/Groups',
    description: 'A group as the source knows it; keys in externalId carry its meaning in Clew.',
    schema: SCIM.group,
    schemaExtensions: [{ schema: SCIM.unit, required: false }],
    meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/Group` },
  },
];
const attribute = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
  name,
  type,
  multiValued: false,
  required: false,
  caseExact: false,
  mutability: 'readWrite',
  returned: 'default',
  uniqueness: 'none',
  ...extra,
});
export const schemaDocuments = (base: string) => [
  {
    schemas: [SCIM.schema],
    id: SCIM.user,
    name: 'User',
    description: 'A person who may sign in to Clew. Requires an externalId, a userName, a name and an e-mail address.',
    attributes: [
      attribute('userName', 'string', { required: true, uniqueness: 'server' }),
      attribute('externalId', 'string', { required: true, caseExact: true, uniqueness: 'server' }),
      attribute('displayName', 'string', { required: true }),
      attribute('name', 'complex', {
        subAttributes: [
          attribute('formatted', 'string'),
          // Read when a person is sent without a display name, and not held: the name is one string.
          attribute('givenName', 'string', { mutability: 'writeOnly', returned: 'never' }),
          attribute('familyName', 'string', { mutability: 'writeOnly', returned: 'never' }),
        ],
      }),
      attribute('emails', 'complex', {
        multiValued: true,
        required: true,
        description:
          'Clew publishes one address: a work address, otherwise one without a type, otherwise any other that was sent. Within each it takes the primary address before the first. An entry whose value is empty or missing is left out. The selected address is returned with type "work" and primary true.',
        subAttributes: [attribute('value', 'string'), attribute('type', 'string'), attribute('primary', 'boolean')],
      }),
      attribute('photos', 'complex', {
        multiValued: true,
        description:
          'Up to two optional HTTPS portrait references. Whole-list PATCH is supported. A thumbnail is preferred for display.',
        subAttributes: [
          attribute('value', 'reference', { required: true, referenceTypes: ['external'], caseExact: true }),
          attribute('type', 'string', { canonicalValues: ['photo', 'thumbnail'] }),
        ],
      }),
      attribute('phoneNumbers', 'complex', {
        multiValued: true,
        subAttributes: [
          attribute('value', 'string'),
          attribute('type', 'string', { canonicalValues: [...canonicalPhoneTypes] }),
        ],
      }),
      attribute('title', 'string'),
      attribute('active', 'boolean'),
      attribute('groups', 'complex', {
        multiValued: true,
        mutability: 'readOnly',
        subAttributes: [
          attribute('value', 'string', { mutability: 'readOnly' }),
          attribute('display', 'string', { mutability: 'readOnly' }),
          attribute('$ref', 'reference', { mutability: 'readOnly', referenceTypes: ['Group'] }),
        ],
      }),
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCIM.user}` },
  },
  {
    schemas: [SCIM.schema],
    id: SCIM.group,
    name: 'Group',
    description:
      'A group of users. unit:, unit-manager:, capability: and position: keys in externalId carry meaning in Clew. The key protected is refused (D93), and so is a key written wrong (D96). A group as a member is refused. A unit: group may name the unit above it in the unit extension (D99).',
    attributes: [
      attribute('displayName', 'string', { required: true }),
      attribute('externalId', 'string', {
        caseExact: true,
        uniqueness: 'server',
        description:
          'Clew requires this source key on POST. PUT preserves the stored key when the value is absent, null or empty. PATCH can remove the key or set it to null.',
      }),
      attribute('members', 'complex', {
        multiValued: true,
        subAttributes: [
          attribute('value', 'string', { mutability: 'immutable' }),
          attribute('display', 'string', { mutability: 'readOnly' }),
          attribute('$ref', 'reference', { mutability: 'readOnly', referenceTypes: ['User'] }),
        ],
      }),
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCIM.group}` },
  },
  {
    schemas: [SCIM.schema],
    id: SCIM.employment,
    name: 'Employment',
    description: 'Current employments with their unit and optional details about each job.',
    attributes: [
      attribute('employments', 'complex', {
        multiValued: true,
        subAttributes: [
          attribute('unitId', 'string', { required: true, caseExact: true }),
          attribute('externalId', 'string', {
            caseExact: true,
            description:
              "The directory's own id for this employment, where it has one that stays with the employment: the same id when the title, the extent, the unit or the manager changes, and never given to another employment, also after this one has ended. A directory whose id does not stay sends none. Text of at most 512 UTF-16 code units, compared exactly. An id names one employment of the user: two entries that otherwise say the same are then two, and an 'add' of an id the user holds changes that employment, whole: what the entry leaves out the employment no longer has. An entry with an id is never the entry held without one, so ids are first sent with the whole list. Without ids, entries that say the same are one.",
          }),
          attribute('primary', 'boolean', {
            description:
              "True on the user's main employment, on at most one employment of a list. Clew returns the list with that employment first. Where none is marked, the first entry sent is the main one. The main employment's unit is the unit the user acts as, which an approval follows; the user still belongs to the unit of every employment and leads every unit whose manager group they are in, and what is opened to a unit reaches them through each.",
          }),
          attribute('title', 'string'),
          attribute('employmentType', 'string', { description: "The source's label for the form of employment." }),
          attribute('startDate', 'string', {
            description:
              'First calendar day of this employment in YYYY-MM-DD format, with a year from 0001 through 9999.',
          }),
          attribute('employmentPercentage', 'decimal', {
            description:
              'Percentage of full-time hours for this employment. Send a JSON number from 0 to 100 inclusive without a percent sign. Use 50 for half time.',
          }),
          attribute('managerId', 'string', {
            caseExact: true,
            description:
              "The Clew-assigned 'id' of the manager's SCIM User in the same organisation. Match the source's 'externalId' to that User before sending the employment. A user cannot name themselves as manager.",
          }),
        ],
      }),
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCIM.employment}` },
  },
  {
    schemas: [SCIM.schema],
    id: SCIM.unit,
    name: 'Unit',
    description:
      'The place of a unit: group in the organisation tree (D99) and what other systems know the unit by (D148). Carried by a unit: group only; a tree is pushed from the root down and removed from the leaves up.',
    attributes: [
      attribute('parent', 'string', {
        caseExact: true,
        description:
          'The externalId of the unit group above this one, unit:<unitId>; absent on a root. It must exist in the same organisation and may not close a cycle.',
      }),
      attribute('identifiers', 'complex', {
        multiValued: true,
        description:
          "What other systems know the unit by, such as the code an economy system books its costs on. The list is sent whole: an entry has no id to be changed by. Stored exactly as sent and told to a connected system whose capability asks for the entry's type.",
        subAttributes: [
          attribute('type', 'string', {
            required: true,
            caseExact: true,
            description: "The directory's own word for the kind of identifier, such as ansvar. At most 64 characters.",
          }),
          attribute('value', 'string', {
            required: true,
            caseExact: true,
            description: 'The identifier as the other system writes it. At most 256 characters.',
          }),
        ],
      }),
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCIM.unit}` },
  },
];
