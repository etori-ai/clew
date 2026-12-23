/** The registration and action are resolved by the server, as is the person who owns the decision. */
interface Action {
  personId: string;
  connector: string;
  capability: string;
}

/** An immutable grant identity. A replacement grant has a new id. Times are UTC epoch milliseconds. */
export type PersonalMandate = Action & { id: string; revoked: boolean } & (
    | { kind: 'once'; requestId: string; reservedBy?: string }
    | { kind: 'conversation'; conversationId: string }
    | { kind: 'period'; from: number; until: number }
    | { kind: 'ongoing' }
  );

export type MandateCheck = Action & {
  now: number;
  /** Fresh personal authorization and the current administrative rule (including eligibility for undo). */
  authorized: boolean;
  adminPermits: boolean;
  allowedKinds: readonly PersonalMandate['kind'][];
  standing: boolean;
  conversationId: string;
  /** Identifies the exact proposed operation, including its inputs. */
  requestId: string;
  decisionId: string;
} & ({ stage: 'decision' } | { stage: 'dispatch'; mandateId: string });

export type MandateResult =
  { kind: 'denied' } | { kind: 'confirm' } | { kind: 'automatic'; mandateId: string; reserveFor?: string };

/**
 * Check the same grant at approval and immediately before every dispatch. The caller must persist a returned
 * reservation atomically with the decision against the locked grant. Dispatch cannot create a reservation.
 * A confirmation requires a separate human decision and never authorizes sending a queued operation.
 */
export function checkMandate(check: MandateCheck, grant?: PersonalMandate): MandateResult {
  if (!check.authorized) return { kind: 'denied' };
  const confirm = { kind: 'confirm' } as const;
  if (
    !grant ||
    grant.revoked ||
    check.standing ||
    !check.adminPermits ||
    !check.allowedKinds.includes(grant.kind) ||
    grant.personId !== check.personId ||
    grant.connector !== check.connector ||
    grant.capability !== check.capability ||
    (check.stage === 'dispatch' && check.mandateId !== grant.id)
  )
    return confirm;

  const automatic = { kind: 'automatic', mandateId: grant.id } as const;
  switch (grant.kind) {
    case 'once':
      if (!check.requestId || grant.requestId !== check.requestId || !check.decisionId) return confirm;
      if (grant.reservedBy !== undefined) return grant.reservedBy === check.decisionId ? automatic : confirm;
      return check.stage === 'decision' ? { ...automatic, reserveFor: check.decisionId } : confirm;
    case 'conversation':
      return check.conversationId && grant.conversationId === check.conversationId ? automatic : confirm;
    case 'period':
      return Number.isFinite(grant.from) &&
        Number.isFinite(grant.until) &&
        grant.from <= check.now &&
        check.now < grant.until
        ? automatic
        : confirm;
    case 'ongoing':
      return automatic;
  }
}
