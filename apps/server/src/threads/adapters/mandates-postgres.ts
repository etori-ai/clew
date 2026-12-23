import { and, asc, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { Value } from 'typebox/value';
import { audiencedActorOf, inAudience, type Registry } from '@clew/connectors';
import { database, schema, type Transaction } from '@clew/db';
import {
  MandateInputSchema,
  type AuthenticatedContext,
  type MandateInput,
  type MandateKind,
  type MandateOffer,
  type MandateView,
} from '@clew/contracts';
import { authorizationVersion } from '../../auth-crypto';
import { InputError } from '../../context';
import { personFields } from '../../person-context';
import type { Execution } from '../../modules/executions/model';
import { checkMandate, type PersonalMandate } from '../mandates';

const {
  assistantMandates: grants,
  assistantMandateUses: uses,
  people,
  accessGrants,
  groups,
  groupMembers,
  connectors,
  threads,
} = schema;
type Row = typeof grants.$inferSelect;
const policyColumns = {
  id: connectors.id,
  registrationId: connectors.registrationId,
  state: connectors.state,
  toolsEnabled: connectors.toolsEnabled,
  capabilities: connectors.capabilities,
  audience: connectors.audience,
};
type Policy = Pick<typeof connectors.$inferSelect, keyof typeof policyColumns>;
type Person = ReturnType<typeof personFields>;
/**
 * A grant as stored: the person's view of it with a one-off grant's work item by its id. The route names the item only
 * while the person may read it, and never sends the id on.
 */
export type StoredMandate = MandateView & { threadId?: string };

function view(row: Row): StoredMandate {
  return {
    id: row.id,
    connector: row.connector,
    capability: row.capability,
    kind: row.kind,
    registrationId: row.registrationId,
    mandateRevision: row.mandateRevision,
    createdAt: row.createdAt.toISOString(),
    ...(row.requestId ? { requestId: row.requestId } : {}),
    ...(row.threadId ? { threadId: row.threadId } : {}),
    ...(row.reservedBy ? { reserved: true } : {}),
    ...(row.conversationId ? { conversationId: row.conversationId } : {}),
    ...(row.from && row.until ? { from: row.from.getTime(), until: row.until.getTime() } : {}),
  };
}

function personal(row: Row): PersonalMandate {
  const scope = {
    id: row.id,
    personId: row.personId,
    connector: row.connector,
    capability: row.capability,
    revoked: !!row.revokedAt,
  };
  switch (row.kind) {
    case 'once':
      return {
        ...scope,
        kind: row.kind,
        requestId: row.requestId!,
        ...(row.reservedBy ? { reservedBy: row.reservedBy } : {}),
      };
    case 'conversation':
      return { ...scope, kind: row.kind, conversationId: row.conversationId! };
    case 'period':
      return { ...scope, kind: row.kind, from: row.from!.getTime(), until: row.until!.getTime() };
    case 'ongoing':
      return { ...scope, kind: row.kind };
  }
}

/** Re-read personal authority under the ledger's transaction. No other connection or connector I/O while locked. */
async function currentPerson(tx: Transaction, id: string, version: string, lock: 'share' | 'update' = 'share') {
  const [access] = await tx
    .select({ person: people, grant: accessGrants })
    .from(people)
    .innerJoin(accessGrants, eq(accessGrants.personId, people.id))
    .where(and(eq(people.id, id), eq(people.enabled, true)))
    .for(lock);
  if (!access || authorizationVersion(access) !== version) return undefined;
  const memberships = await tx
    .select({ externalId: groups.externalId })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.personId, id), isNotNull(groups.externalId)))
    .for('share');
  return personFields(
    access,
    memberships.map(m => m.externalId!),
    version,
  );
}

async function policyFor(tx: Transaction, connector: string) {
  const [policy] = await tx.select(policyColumns).from(connectors).where(eq(connectors.id, connector)).for('share');
  return policy;
}
async function interactive(tx: Transaction, personId: string, id: string) {
  const [conversation] = await tx
    .select({ trigger: threads.trigger })
    .from(threads)
    .where(and(eq(threads.personId, personId), eq(threads.kind, 'question'), eq(threads.id, id)))
    .for('share');
  return !!conversation && !conversation.trigger.standing;
}

export function postgresMandates(registry: Registry, clock: () => Date, ids: () => string) {
  function offer(person: Person, policy: Policy, capability: string): MandateOffer | undefined {
    const rule = policy.capabilities[capability];
    const actor = audiencedActorOf(person);
    const found = registry.allowed(actor, capability);
    if (
      !found ||
      found.connector.id !== policy.id ||
      found.capability.review ||
      !found.capability.undo ||
      policy.state !== 'enabled' ||
      !policy.toolsEnabled ||
      !inAudience(policy.audience, actor) ||
      !rule?.alone ||
      !rule.mandateRevision ||
      !rule.mandateKinds?.length ||
      rule.enabled === false ||
      rule.model === false ||
      policy.capabilities[found.capability.undo.capability]?.enabled === false ||
      !registry.aloneRule(policy.id, capability)
    )
      return undefined;
    return {
      connector: policy.id,
      capability,
      title: found.capability.title,
      source: found.connector.source,
      registrationId: policy.registrationId,
      mandateRevision: rule.mandateRevision,
      kinds: rule.mandateKinds,
    };
  }

  async function offers(persona: AuthenticatedContext): Promise<MandateOffer[]> {
    await persona.authorize();
    await registry.refreshGovernance();
    const rows = await database()
      .select(policyColumns)
      .from(connectors)
      .where(eq(connectors.state, 'enabled'))
      .orderBy(asc(connectors.id));
    return rows.flatMap(row => Object.keys(row.capabilities).flatMap(name => offer(persona, row, name) ?? []));
  }

  async function list(persona: AuthenticatedContext): Promise<StoredMandate[]> {
    await persona.authorize();
    const rows = await database()
      .select()
      .from(grants)
      .where(and(eq(grants.personId, persona.id), isNull(grants.revokedAt)))
      .orderBy(desc(grants.createdAt), asc(grants.id));
    return rows.map(view);
  }

  async function grant(persona: AuthenticatedContext, input: MandateInput): Promise<StoredMandate> {
    await persona.authorize();
    if (!Value.Check(MandateInputSchema, input)) throw new InputError('Ogiltigt mandat.');
    await registry.refreshGovernance();
    return database().transaction(async tx => {
      const person = await currentPerson(tx, persona.id, persona.authorizationVersion, 'update');
      const policy = await policyFor(tx, input.connector);
      const allowed = person && policy && offer(person, policy, input.capability);
      if (
        !allowed ||
        allowed.registrationId !== input.registrationId ||
        allowed.mandateRevision !== input.mandateRevision ||
        !allowed.kinds.includes(input.kind)
      )
        throw new InputError('Åtgärden kan inte delegeras. Läs in sidan igen.');
      if (input.kind === 'conversation' && !(await interactive(tx, persona.id, input.conversationId)))
        throw new InputError('Välj ett eget samtal.');
      const at = clock();
      if (input.kind === 'period' && (input.from >= input.until || input.until <= at.getTime()))
        throw new InputError('Välj en giltig tidsperiod med en sluttid i framtiden.');
      // Concurrent retries of a consent form are one grant. Serialize them on the owner above, so
      // revoking the visible row cannot leave an identical second permission behind.
      const [same] = await tx
        .select()
        .from(grants)
        .where(
          and(
            eq(grants.personId, persona.id),
            eq(grants.connector, input.connector),
            eq(grants.capability, input.capability),
            eq(grants.registrationId, input.registrationId),
            eq(grants.mandateRevision, input.mandateRevision),
            eq(grants.kind, input.kind),
            isNull(grants.revokedAt),
            input.kind === 'conversation' ? eq(grants.conversationId, input.conversationId) : undefined,
            input.kind === 'once' ? eq(grants.requestId, input.requestId) : undefined,
            input.kind === 'period'
              ? and(eq(grants.from, new Date(input.from)), eq(grants.until, new Date(input.until)))
              : undefined,
          ),
        )
        .limit(1)
        .for('share');
      if (same) return view(same);
      const [saved] = await tx
        .insert(grants)
        .values({
          id: ids(),
          personId: persona.id,
          createdAt: at,
          connector: input.connector,
          registrationId: input.registrationId,
          capability: input.capability,
          mandateRevision: input.mandateRevision,
          kind: input.kind,
          requestId: input.kind === 'once' ? input.requestId : null,
          threadId: input.kind === 'once' ? (input.threadId ?? null) : null,
          conversationId: input.kind === 'conversation' ? input.conversationId : null,
          from: input.kind === 'period' ? new Date(input.from) : null,
          until: input.kind === 'period' ? new Date(input.until) : null,
        })
        .returning();
      await tx.insert(schema.audit).values({
        actor: persona.principal.id,
        action: 'assistant.mandate.granted',
        subject: 'mandate:' + saved!.id,
        createdAt: at,
        details: { connector: input.connector, capability: input.capability, kind: input.kind },
      });
      return view(saved!);
    });
  }

  async function revoke(persona: AuthenticatedContext, id: string): Promise<boolean> {
    await persona.authorize();
    return database().transaction(async tx => {
      const at = clock();
      const [removed] = await tx
        .update(grants)
        .set({ revokedAt: at })
        .where(and(eq(grants.id, id), eq(grants.personId, persona.id), isNull(grants.revokedAt)))
        .returning({ id: grants.id });
      if (!removed) return false;
      await tx.insert(schema.audit).values({
        actor: persona.principal.id,
        action: 'assistant.mandate.revoked',
        subject: 'mandate:' + id,
        createdAt: at,
      });
      return true;
    });
  }

  /** Only the ledger calls this, after inserting/locking the execution and before enqueue/dispatch. */
  async function check(
    tx: Transaction,
    e: Execution,
    phase: 'approve' | 'dispatch',
    conversation?: string,
  ): Promise<boolean> {
    if (e.presentation?.by !== 'assistant' || e.compensates) return false;
    const person = await currentPerson(tx, e.personId, e.authorizationVersion);
    if (!person || e.principal !== person.principal.id || person.unitId !== e.unitId) return false;
    const policy = await policyFor(tx, e.connector);
    const allowed = policy && offer(person, policy, e.operation);
    if (!allowed) return false;
    const [bound] = phase === 'dispatch' ? await tx.select().from(uses).where(eq(uses.executionId, e.id)) : [];
    const conversationId = phase === 'dispatch' ? bound?.conversationId : conversation;
    if (!conversationId || !(await interactive(tx, e.personId, conversationId))) return false;
    const candidates = await tx
      .select()
      .from(grants)
      .where(
        and(
          eq(grants.personId, e.personId),
          eq(grants.connector, e.connector),
          eq(grants.capability, e.operation),
          eq(grants.registrationId, allowed.registrationId),
          eq(grants.mandateRevision, allowed.mandateRevision),
          isNull(grants.revokedAt),
          bound ? eq(grants.id, bound.mandateId) : undefined,
        ),
      )
      .orderBy(asc(grants.id))
      .for('update');
    // A grant can expire while waiting on a competing reservation or revocation. Sample time after acquiring locks.
    const now = clock().getTime();
    const rank: Record<MandateKind, number> = { once: 0, conversation: 1, period: 2, ongoing: 3 };
    for (const candidate of candidates.sort((a, b) => rank[a.kind] - rank[b.kind])) {
      const result = checkMandate(
        {
          now,
          personId: e.personId,
          connector: e.connector,
          capability: e.operation,
          requestId: e.digest,
          decisionId: e.id,
          conversationId,
          authorized: true,
          adminPermits: true,
          allowedKinds: allowed.kinds,
          standing: false, // Only an interactive turn reaches the ledger's automatic decision path.
          ...(bound ? { stage: 'dispatch', mandateId: bound.mandateId } : { stage: 'decision' }),
        },
        personal(candidate),
      );
      if (result.kind !== 'automatic') continue;
      if (result.reserveFor)
        await tx.update(grants).set({ reservedBy: result.reserveFor }).where(eq(grants.id, candidate.id));
      if (!bound) await tx.insert(uses).values({ executionId: e.id, mandateId: candidate.id, conversationId });
      return true;
    }
    return false;
  }
  return { list, grant, revoke, offers, check };
}
