/**
 * What an installation holds after a push, read through SCIM alone (D68): the check a team writing a provisioner
 * points at Clew to see whether its mapping did what it meant. It only reads. A finding is `ok`, a `warn` (the push
 * was accepted and somebody will not get what the source intended) or a `fail` (the endpoint or the token is wrong).
 * It needs nothing of Clew's but the group keys, the one way Clew reads them, and the capability names in
 * `packages/contracts/src/scim-group-key.ts`, which a copy of this folder carries along. Take that file from the
 * installation's own release, and again on every upgrade: a capability the installation has and the copy does not is
 * reported as one the check does not know.
 */
import {
  UNIT_KEY,
  MANAGER_KEY,
  CAPABILITY_KEY,
  POSITION_KEY,
  PROTECTED_KEY,
  isCapability,
  readScimGroupKey,
  reservedScimGroupKey,
} from '../../packages/contracts/src/scim-group-key';
import { ScimClientError, type Fetch, type ScimClient } from './client';

export interface Finding {
  level: 'ok' | 'warn' | 'fail';
  text: string;
}
interface UserRow {
  id: string;
  userName: string;
  active: boolean;
  title?: string;
  phoneNumbers?: Array<{ value: string }>;
  [EMPLOYMENT_EXTENSION]?: {
    employments?: Array<{ unitId: string; externalId?: string; primary?: boolean; title?: string; managerId?: string }>;
  };
  groups?: Array<{ value: string }>;
}
/** D114: the extension a user's current employments travel in, written out here rather than read from Clew's contracts. */
const EMPLOYMENT_EXTENSION = 'urn:clew:params:scim:schemas:extension:employment:2.0:User';
/** D99: the extension a `unit:` group names the unit above it in. */
const UNIT_EXTENSION = 'urn:clew:params:scim:schemas:extension:unit:2.0:Group';
interface GroupRow {
  id: string;
  externalId?: string;
  displayName: string;
  [UNIT_EXTENSION]?: { parent?: string; identifiers?: Array<{ type: string; value: string }> };
}
const PAGE = 200;
/**
 * Every row, a page at a time. Clew reads each page on its own, so a row another writer adds or removes meanwhile
 * shifts the rows after it: one that comes round again is counted once.
 */
async function all<T extends { id: string }>(client: ScimClient, path: string, query: string): Promise<T[]> {
  const rows = new Map<string, T>();
  for (let startIndex = 1; ;) {
    const { body } = await client.request('GET', `${path}?startIndex=${startIndex}&count=${PAGE}&${query}`);
    for (const row of (body.Resources ?? []) as T[]) if (!rows.has(row.id)) rows.set(row.id, row);
    startIndex += body.itemsPerPage ?? 0;
    if (!body.itemsPerPage || startIndex > body.totalResults) return [...rows.values()];
  }
}
/** At most five names and how many more: a finding names enough to start looking, not a whole directory. */
const some = (names: string[]) =>
  names.slice(0, 5).join(', ') + (names.length > 5 ? ` (and ${names.length - 5} more)` : '');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What the caller knows the source to hold, for the check to compare with: how many roots its tree has. */
export interface Expected {
  roots?: number;
}
export async function checkProvisioning(
  baseUrl: string,
  client: ScimClient,
  fetchImpl: Fetch = fetch,
  expected: Expected = {},
) {
  const findings: Finding[] = [],
    say = (level: Finding['level'], text: string) => void findings.push({ level, text });
  const anonymous = await fetchImpl(baseUrl.replace(/\/+$/, '') + '/ServiceProviderConfig');
  if (anonymous.status === 401 && (anonymous.headers.get('content-type') ?? '').startsWith('application/scim+json'))
    say('ok', 'Without a token the endpoint answers 401 with the SCIM error resource.');
  else
    say(
      'fail',
      `Without a token the endpoint answered ${anonymous.status} (${anonymous.headers.get('content-type') ?? 'no content type'}); a SCIM server at this address answers 401 as application/scim+json. Check the address: it ends in /scim/v2.`,
    );
  let config: any;
  try {
    config = (await client.request('GET', '/ServiceProviderConfig')).body;
  } catch (error) {
    say(
      'fail',
      error instanceof ScimClientError && error.status === 401
        ? 'The token was refused: it is mistyped, revoked, or rotated out and past its grace period.'
        : `The service provider configuration could not be read: ${(error as Error).message}`,
    );
    return findings;
  }
  say(
    'ok',
    `The token is accepted. PATCH ${config.patch?.supported ? 'yes' : 'no'}, filter ${config.filter?.supported ? `yes (at most ${config.filter.maxResults} rows a page)` : 'no'}, bulk ${config.bulk?.supported ? 'yes' : 'no'}, sort ${config.sort?.supported ? 'yes' : 'no'}, ETags ${config.etag?.supported ? 'yes' : 'no'}.`,
  );
  const users = await all<UserRow>(
      client,
      '/Users',
      `attributes=userName,active,title,groups.value,phoneNumbers.value,${EMPLOYMENT_EXTENSION}:employments`,
    ),
    groups = await all<GroupRow>(client, '/Groups', 'excludedAttributes=members');
  // A key written wrong, stored before the server began refusing it (D96): a reserved word in another case or with
  // space in or before it, a unit key without a unit id or with space around it, or `protected`. Clew reads a key as the
  // server accepts it (`readScimGroupKey`), so such a key gives nobody anything and the group is a plain group to Clew,
  // which an administrator may still map to a capability (D85); the next write of it is refused, and it is counted as
  // none of the kinds below.
  const miswritten = groups.filter(g => {
    const prefix = reservedScimGroupKey(g.externalId ?? '');
    return prefix !== undefined && (prefix === PROTECTED_KEY || !readScimGroupKey(g.externalId));
  });
  // A `capability:` key whose name is not in the closed list (D85) is written wrong as well, unless the installation is
  // newer than the check's copy of the list and knows the name, so it is named apart. Like any group, an administrator
  // may map it to a capability. It is counted as none of the kinds below either.
  const unknown = groups.filter(g => {
    const key = readScimGroupKey(g.externalId);
    return key?.prefix === CAPABILITY_KEY && !isCapability(key.value);
  });
  const flagged = new Set([...miswritten, ...unknown]),
    sound = groups.filter(g => !flagged.has(g));
  const active = users.filter(u => u.active),
    deactivated = users.filter(u => !u.active),
    keyOf = new Map(groups.map(g => [g.id, g.externalId ?? ''])),
    keyed = (prefix: string) => sound.filter(g => readScimGroupKey(g.externalId)?.prefix === prefix),
    units = keyed(UNIT_KEY),
    managers = keyed(MANAGER_KEY),
    capabilities = keyed(CAPABILITY_KEY),
    positions = keyed(POSITION_KEY),
    plain = sound.length - units.length - managers.length - capabilities.length - positions.length;
  say('ok', `${plural(users.length, 'user', 'users')}: ${active.length} active, ${deactivated.length} deactivated.`);
  const counts = [
    `${units.length} unit, ${managers.length} unit-manager, ${capabilities.length} capability, ${positions.length} position, ${plain} plain (${groups.filter(g => !g.externalId).length} without an externalId)`,
    ...(miswritten.length ? [`${miswritten.length} with a key written wrong`] : []),
    ...(unknown.length ? [`${unknown.length} with a capability the check does not know`] : []),
  ];
  say(
    'ok',
    `${plural(groups.length, 'group', 'groups')}: ${counts.length === 1 ? counts[0] : `${counts.slice(0, -1).join(', ')} and ${counts.at(-1)}`}.`,
  );
  // Who is in a group counts the active people only: a deactivated person is nobody's colleague and leads nobody (D99),
  // as Administration › Organisation reads the same tree.
  const activeIn = new Map<string, number>();
  for (const u of active) for (const g of u.groups ?? []) activeIn.set(g.value, (activeIn.get(g.value) ?? 0) + 1);
  // A person belongs to a unit by an employment on it, or by its `unit:` group, and leads one by its `unit-manager:`
  // group (D147), each with a key written right; one written wrong places nobody, and neither does an employment on a
  // unit the organisation does not hold, so a person whose only unit is such a one is named here too.
  const jobsOf = (u: UserRow) => u[EMPLOYMENT_EXTENSION]?.employments ?? [];
  const unitIds = new Set(units.map(g => g.externalId!.slice(UNIT_KEY.length))),
    unitOfGroup = new Map(units.map(g => [g.id, g.externalId!.slice(UNIT_KEY.length)])),
    belongsTo = (u: UserRow) =>
      new Set([
        ...jobsOf(u).flatMap(job => (unitIds.has(job.unitId) ? [job.unitId] : [])),
        ...(u.groups ?? []).flatMap(g => unitOfGroup.get(g.value) ?? []),
      ]),
    leading = new Set(managers.map(g => g.id)),
    unassigned = active.filter(u => !belongsTo(u).size && !(u.groups ?? []).some(g => leading.has(g.value))),
    // The units somebody active belongs to, by unit id: by an employment as much as by the `unit:` group (D149). A
    // directory that sends employments need send no unit membership, so a unit's people are never counted by its
    // members alone.
    peopled = new Set(active.flatMap(u => [...belongsTo(u)])),
    unitIdOf = (g: GroupRow) => g.externalId!.slice(UNIT_KEY.length);
  if (unassigned.length)
    say(
      'warn',
      `${plural(unassigned.length, 'active user has', 'active users have')} no employment on a unit and no unit: or unit-manager: group, and can do nothing in Clew: ${some(unassigned.map(u => u.userName))}.`,
    );
  else if (active.length) say('ok', 'Every active user is in a unit.');
  // A title Clew cannot read is left out and never refused (D110), so a mapping that sends none, or sends something
  // else in its place, shows here and nowhere else. A person's title is the titles of their employments, or the core
  // `title` (D114): what the user list shows.
  const titled = active.filter(u => u.title || jobsOf(u).some(job => job.title)).length;
  if (active.length)
    say(
      'ok',
      titled
        ? `${titled} of ${plural(active.length, 'active user', 'active users')} ${titled === 1 ? 'has' : 'have'} a title.`
        : 'No active user has a title: the source sends none, or sends one Clew could not read as text.',
    );
  // D114: phone numbers and employments are shown on a person's profile. What Clew cannot read of them is left out
  // without a refusal, so the counts are where a mapping that sends nothing readable shows.
  if (active.length)
    say(
      'ok',
      `Phone numbers on ${active.filter(u => u.phoneNumbers?.length).length} of ${plural(active.length, 'active user', 'active users')}, employments on ${active.filter(u => jobsOf(u).length).length}.`,
    );
  // D159: an employment may carry the directory's id for it and its mark on the main one. Neither is required, so a
  // mapping that means to send them and does not shows here; a directory that sends neither is told nothing of it.
  // Counted on the active users, whose employments place them: both counts are said when either is seen, so a
  // directory that marks and sends no id reads that its marks arrived.
  const employed = active.filter(u => jobsOf(u).length),
    jobs = employed.flatMap(jobsOf),
    several = employed.filter(u => jobsOf(u).length > 1),
    marked = (users: typeof active) => users.filter(u => jobsOf(u).some(job => job.primary)).length;
  if (jobs.some(job => job.externalId !== undefined || job.primary))
    say(
      'ok',
      `The directory's id on ${jobs.filter(job => job.externalId !== undefined).length} of the active users' ${plural(jobs.length, 'employment', 'employments')}. A main employment is marked for ${marked(employed)} of the ${plural(employed.length, 'active user', 'active users')} with an employment${
        several.length ? `, ${marked(several)} of the ${several.length} with several` : ''
      }; where none is marked it is the first one sent.`,
    );
  // D108 item 5: a position is membership of a `position:` group and gives no access, so a mapping that sends none
  // shows here and nowhere else.
  if (active.length && positions.length) {
    const held = active.filter(u => (u.groups ?? []).some(g => keyOf.get(g.value)?.startsWith(POSITION_KEY))).length;
    say(
      'ok',
      `Positions on ${held} of ${plural(active.length, 'active user', 'active users')}, from ${plural(positions.length, 'position', 'positions')}.`,
    );
  }
  const named = new Set(units.map(g => g.externalId!.slice(UNIT_KEY.length)));
  // An employment is refused when it is written on a unit Clew does not hold; a unit removed afterwards leaves it.
  const adrift = active.flatMap(u =>
    jobsOf(u)
      .filter(job => !named.has(job.unitId))
      .map(job => `${u.userName} (${job.unitId})`),
  );
  if (adrift.length)
    say(
      'warn',
      `${plural(adrift.length, 'employment names', 'employments name')} a unit that is no longer held. Send current employments for the affected users: ${some(adrift)}.`,
    );
  // D147: whom a person reports to is the manager each employment names, by the id Clew gave them, and Clew works
  // none out from the tree. Counted as Administration › Organisation counts it: of the active people placed on a unit,
  // those who report to nobody, because no employment of theirs names a manager, the manager named is deactivated, or
  // the two name each other. They are on nobody's list in Personal. Somebody heads the organisation, or each part of
  // it, and reports to nobody by right: a person who leads a unit that no led unit stands above. They are named with
  // the rest and are no warning.
  const working = new Map(active.map(u => [u.id, u])),
    namedBy = (u: UserRow) =>
      new Set(jobsOf(u).flatMap(job => (job.managerId && job.managerId !== u.id ? [job.managerId] : []))),
    reportsTo = (u: UserRow) =>
      [...namedBy(u)].some(id => {
        const manager = working.get(id);
        return manager !== undefined && !namedBy(manager).has(u.id);
      }),
    placed = active.filter(u => !unassigned.includes(u)),
    unmanaged = placed.filter(u => !reportsTo(u)),
    unitAbove = new Map(
      units.map(g => [g.externalId!.slice(UNIT_KEY.length), g[UNIT_EXTENSION]?.parent?.slice(UNIT_KEY.length)]),
    ),
    unitLed = new Map(managers.map(g => [g.id, g.externalId!.slice(MANAGER_KEY.length)])),
    leads = (u: UserRow) => (u.groups ?? []).flatMap(g => unitLed.get(g.value) ?? []),
    ledUnits = new Set(active.flatMap(leads)),
    heads = (u: UserRow) =>
      leads(u).some(unit => {
        let hops = 0;
        for (let at = unitAbove.get(unit); at !== undefined && hops <= unitAbove.size; at = unitAbove.get(at), hops++)
          if (ledUnits.has(at)) return false;
        return true;
      }),
    gaps = unmanaged.filter(u => !heads(u)).length,
    managed = placed.length - unmanaged.length;
  if (placed.length)
    say(
      gaps ? 'warn' : 'ok',
      unmanaged.length === placed.length && gaps
        ? 'No active user reports to anybody: no employment names an active manager, so Personal is empty for everyone. Send managerId on each employment.'
        : `${managed} of ${plural(placed.length, 'active user', 'active users')} on a unit ${managed === 1 ? 'reports' : 'report'} to a manager their employment names.${
            unmanaged.length
              ? ` ${unmanaged.length === 1 ? 'One reports' : `${unmanaged.length} report`} to nobody, with no manager named, only a deactivated one, or one who names them back: ${some(unmanaged.map(u => u.userName))}.`
              : ''
          }`,
    );
  // D147: who is a manager. Somebody who leads a unit is one, and so is somebody people report to who leads none.
  // The two are apart from where a person belongs: a unit may be led by someone who is employed on another, which is
  // said here so that a directory that meant otherwise sees it. Somebody who leads a unit and belongs to none is the
  // manager of that unit, and no unit's count of people holds them: their employment was not sent, or is on a unit the
  // organisation does not hold.
  const reportedTo = new Set(
      placed.flatMap(u => [...namedBy(u)].filter(id => working.has(id) && !namedBy(working.get(id)!).has(u.id))),
    ),
    leaders = active.filter(u => leads(u).length),
    fromElsewhere = leaders.filter(u => leads(u).some(unit => !belongsTo(u).has(unit))),
    reportedOnly = active.filter(u => reportedTo.has(u.id) && !leads(u).length),
    homeless = leaders.filter(u => !belongsTo(u).size);
  if (leaders.length || reportedOnly.length)
    say(
      'ok',
      `${plural(leaders.length + reportedOnly.length, 'manager', 'managers')}: ${leaders.length} lead a unit${
        fromElsewhere.length ? `, ${fromElsewhere.length} of them a unit they do not belong to` : ''
      }${reportedOnly.length ? `, and ${reportedOnly.length} ${reportedOnly.length === 1 ? 'leads none and has' : 'lead none and have'} people who report to them` : ''}.`,
    );
  if (homeless.length)
    say(
      'warn',
      `${plural(homeless.length, 'user leads', 'users lead')} a unit and ${homeless.length === 1 ? 'belongs' : 'belong'} to none, so no unit's count of people holds ${homeless.length === 1 ? 'the user' : 'them'}. Send the employment, or the unit: group for a directory that sends no employments: ${some(homeless.map(u => u.userName))}.`,
    );
  const unnamed = managers.map(g => g.externalId!.slice(MANAGER_KEY.length)).filter(id => !named.has(id));
  if (unnamed.length)
    say(
      'warn',
      `${plural(unnamed.length, 'unit has', 'units have')} a unit-manager: group and no unit: group, so the unit is shown by its id instead of a name: ${some(unnamed)}.`,
    );
  // The tree (D99): which unit stands above which, as the unit groups say it.
  const above = new Map(
    units.map(g => [g.externalId!.slice(UNIT_KEY.length), g[UNIT_EXTENSION]?.parent?.slice(UNIT_KEY.length)]),
  );
  const hasBelow = new Set([...above.values()].filter((id): id is string => id !== undefined));
  const depthOf = (id: string) => {
    let depth = 0;
    for (let at = above.get(id); at !== undefined && depth < above.size; at = above.get(at)) depth++;
    return depth;
  };
  const roots = [...above].filter(([, parent]) => parent === undefined || !above.has(parent)).map(([id]) => id);
  if (hasBelow.size) {
    const levels = Math.max(...[...above.keys()].map(depthOf)) + 1;
    say(
      'ok',
      `The units form a tree: ${plural(roots.length, 'root', 'roots')}, ${plural(levels, 'level', 'levels')} deep.`,
    );
  } else if (units.length) say('ok', 'No unit names a unit above it: the organisation is flat.');
  // A unit group written without the extension is a root (D99), so a client that replaces a unit's members and
  // leaves its parent out flattens the tree one unit at a time. Only the source knows how many roots there should be.
  if (expected.roots !== undefined && roots.length !== expected.roots)
    say(
      'warn',
      `The tree has ${plural(roots.length, 'root', 'roots')} where ${expected.roots} ${expected.roots === 1 ? 'was' : 'were'} expected. Check the parent links. Roots: ${some(roots.map(id => UNIT_KEY + id)) || 'none'}.`,
    );
  // D148: what other systems know the units by. Clew reads no meaning from an identifier, so the check only says how
  // many units carry one of each type, and which units with people carry none of a type the others do: a connected
  // system that reads the type answers nothing for those.
  const typed = new Map<string, Set<string>>();
  for (const g of units)
    for (const { type } of g[UNIT_EXTENSION]?.identifiers ?? [])
      typed.set(type, (typed.get(type) ?? new Set()).add(g.id));
  if (typed.size) {
    const staffed = units.filter(g => peopled.has(unitIdOf(g)));
    say(
      'ok',
      `Units carry identifiers for other systems: ${[...typed]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([type, held]) => `'${type}' on ${held.size} of ${units.length}`)
        .join(', ')}.`,
    );
    for (const [type, held] of [...typed].sort(([a], [b]) => a.localeCompare(b))) {
      const without = staffed.filter(g => !held.has(g.id));
      // Worth a line only where the type is the rule: most units with people carry it, and a few do not.
      if (without.length && without.length * 2 < staffed.length)
        say(
          'warn',
          `${plural(without.length, 'unit with people carries', 'units with people carry')} no '${type}' identifier, so a system that reads it answers nothing for ${without.length === 1 ? 'it' : 'them'}: ${some(without.map(g => g.externalId!.slice(UNIT_KEY.length)))}.`,
        );
    }
  }
  // A unit with units below it may be a heading nobody is placed on; one without is a unit somebody should be in: by an
  // employment on it or by its group. A manager group is empty when it has no member. One whose people have all been
  // deactivated is as empty: it names whom it held, not whom it has.
  const empty = [
      ...units.filter(g => !hasBelow.has(unitIdOf(g)) && !peopled.has(unitIdOf(g))),
      ...managers.filter(g => !activeIn.get(g.id)),
    ],
    leftOn = new Set(deactivated.flatMap(u => [...belongsTo(u)])),
    heldByLeavers = new Set([
      ...deactivated.flatMap(u => (u.groups ?? []).map(g => g.value)),
      ...units.filter(g => leftOn.has(unitIdOf(g))).map(g => g.id),
    ]);
  if (empty.length)
    say(
      'warn',
      `${plural(empty.length, 'unit or unit-manager group has', 'unit or unit-manager groups have')} no ${empty.some(g => heldByLeavers.has(g.id)) ? 'active ' : ''}members: ${some(empty.map(g => g.externalId!))}.`,
    );
  // That somebody leads a unit is a fact of its own (D147): its `unit-manager:` group has an active member, and the
  // tree passes nothing on from the unit above. A unit with people that nobody leads is nobody's to read about or to
  // follow up, as Administration › Organisation marks it. Whom its people report to is said on their employments and
  // counted above.
  const led = new Set(managers.filter(g => activeIn.get(g.id)).map(g => g.externalId!.slice(MANAGER_KEY.length)));
  const leaderless = units.filter(g => {
    const unit = g.externalId!.slice(UNIT_KEY.length);
    return peopled.has(unit) && !led.has(unit);
  });
  if (leaderless.length)
    say(
      'warn',
      `${plural(leaderless.length, 'unit has people and nobody who leads it', 'units have people and nobody who leads them')}, so nobody can read about the unit or follow it up: ${some(leaderless.map(g => g.externalId!))}.`,
    );
  // A deactivated person keeps every group a provisioner leaves them in (D68 item 1), and making them active again
  // gives back at once what those groups give. A provisioner that only deactivates leaves a leaver's duties waiting
  // for the return; the example takes a leaver out of every group it owns.
  const holding = (u: UserRow, among: ReadonlySet<string>) =>
    (u.groups ?? []).filter(m => among.has(m.value)).map(m => keyOf.get(m.value)!);
  const duties = new Set([...managers, ...capabilities].map(g => g.id)),
    keepDuties = deactivated.filter(u => holding(u, duties).length);
  if (keepDuties.length)
    say(
      'warn',
      `${plural(keepDuties.length, 'deactivated user is', 'deactivated users are')} still in unit-manager: or capability: groups, and making ${keepDuties.length === 1 ? 'the user' : 'them'} active again gives those duties back at once: ${some(keepDuties.map(u => `${u.userName} (${holding(u, duties).join(', ')})`))}.`,
    );
  // A plain group gives nothing by itself, but one an administrator maps to a capability (D85) gives it back too. So
  // does a group the check counts apart: its key gives nothing as the check reads it, and an administrator can map any
  // group with an `externalId`, as the group picker offers every one.
  const meaningful = new Set([...units, ...managers, ...capabilities]),
    mappable = new Set(groups.filter(g => g.externalId && !meaningful.has(g)).map(g => g.id)),
    keepPlain = deactivated.filter(u => holding(u, mappable).length);
  if (keepPlain.length)
    say(
      'warn',
      `${plural(keepPlain.length, 'deactivated user is', 'deactivated users are')} still in plain groups, and a group an administrator maps to a capability gives it back when ${keepPlain.length === 1 ? 'the user is' : 'they are'} made active again: ${some(keepPlain.map(u => u.userName))}.`,
    );
  if (miswritten.length)
    say(
      'warn',
      `${plural(miswritten.length, 'group carries', 'groups carry')} a key that is written wrong, so Clew reads ${miswritten.length === 1 ? 'it as a plain group, which gives' : 'them as plain groups, which give'} nobody anything unless an administrator maps ${miswritten.length === 1 ? 'it' : 'them'} to a capability: ${some(miswritten.map(g => `'${g.externalId}'`))}.`,
    );
  if (unknown.length)
    say(
      'warn',
      `${plural(unknown.length, 'group names', 'groups name')} a capability the check does not know, so ${unknown.length === 1 ? 'it gives' : 'they give'} nobody anything unless the installation is newer than the check's copy of packages/contracts/src/scim-group-key.ts, or an administrator maps ${unknown.length === 1 ? 'it' : 'them'} to a capability: ${some(unknown.map(g => `'${g.externalId}'`))}.`,
    );
  return findings;
}
