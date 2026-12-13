import { assignmentsOf, relationGrantsOf, type AuthenticatedContext } from '@clew/contracts';
import { photoPresence } from './modules/people/domain';
import type { Access } from '@clew/db/auth';

/** The one number a form is filled in with: the work number, else the mobile one, else the first the directory has. */
export function phoneOf(
  phones: ReadonlyArray<{ type?: string; value: string }> | null | undefined,
): string | undefined {
  const usable = (phones ?? []).filter(phone => phone.value?.trim());
  const typed = (type: string) => usable.find(phone => phone.type?.toLowerCase() === type);
  return (typed('work') ?? typed('mobile') ?? usable[0])?.value.trim();
}

/**
 * The part of an authenticated context that is the person and their authority, read from one access record: the same
 * for a request's session (`authenticate`) and for work with no session behind it (`systemContext`), so the two never
 * hand a connector different people. The caller adds how it was reached: binding, expiry and the check it repeats.
 */
export function personFields(
  access: Access,
  groups: string[],
  version: string,
): Omit<AuthenticatedContext, 'sessionBinding' | 'expiresAt' | 'authorize' | 'delegate'> {
  const relationGrants = relationGrantsOf(access.grant.relations),
    assignments = assignmentsOf(access.grant.assignments);
  return {
    id: access.person.id,
    name: access.person.name,
    ...photoPresence(access.person),
    unitId: access.grant.unitId,
    unitLabel: access.grant.unitLabel,
    role: access.grant.role,
    ...(access.person.userName ? { userName: access.person.userName } : {}),
    // D165: what a connector that takes it may fill a form in with; signed only into such a connector's actor.
    ...(access.person.email ? { email: access.person.email } : {}),
    ...(phoneOf(access.person.phoneNumbers) ? { phone: phoneOf(access.person.phoneNumbers) } : {}),
    organisationId: access.person.organisationId,
    principal: { id: 'person:' + access.person.id, kind: 'person' },
    capabilities: access.grant.capabilities,
    // D121: a relation to people held by grant, from this access record; never a capability.
    ...(relationGrants.length ? { relationGrants } : {}),
    // D135: every assignment from the same record, when the person holds more than one.
    ...(assignments ? { assignments } : {}),
    groups,
    authorizationVersion: version,
  };
}
