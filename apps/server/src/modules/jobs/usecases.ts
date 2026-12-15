import { Value } from 'typebox/value';
import { JOB_DECISION_ID_MAX, JOB_STEPS_MAX, type AuthenticatedContext } from '@clew/contracts';
import { audiencedActorOf, type AudiencedActor } from '@clew/connectors';
import { FollowResponseSchema } from '@clew/connectors/protocol';
import {
  JOB_APPROVAL_MAX,
  JobApprovalInput,
  JobError,
  type Fact,
  type FollowBinding,
  type FollowBindingInput,
  type JobProposal,
  type JobApproval,
  type JobSource,
  type JobStepDraft,
} from './contracts';
import { applies, classify, connectorOf, ledgerSteps, partial, stepProblem } from './domain';
import { DEFAULT_BUDGET, type JobCall, type JobDeps } from './model';

export const ADMIN_CAPABILITY = 'admin.connectors';
const TIMEOUT = Symbol('timeout');
/**
 * Jobs (D55). `assemble` is the composite that replaces per-flow code: for one fact it takes every binding of the fact's
 * kind that the person is inside the audience of, and of its connector (`applies`), asks those followers all at once
 * under a budget, as the person, and merges the step drafts into one proposal that names each of those bindings and its
 * outcome, a connector switched off as degraded. `approve` hands the proposal to the ledger as one decision. `bind` and
 * `unbind` are the administrator's composition layer: a binding is governance (D23), not a process.
 */
export function jobUsecases(deps: JobDeps) {
  const budget = { ...DEFAULT_BUDGET, ...deps.budget };
  const bindingRevision = (b: FollowBinding) =>
    deps.digest([b.id, b.kind, b.capability, b.audience, b.within ?? null, b.enabled, b.updatedAt]);
  const withinBudget = <T>(work: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<typeof TIMEOUT>(resolve => {
      timer = setTimeout(() => resolve(TIMEOUT), ms);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  };
  /** The bindings of a fact kind that are there for this person (`applies`); the rest are not named to them. */
  const bindingsFor = async (actor: AudiencedActor, kind: string) =>
    (await deps.bindings.list(kind)).filter(b => applies(b, actor, id => deps.inConnectorAudience(actor, id)));
  const requireAdmin = (persona: AuthenticatedContext) => {
    if (!persona.capabilities.includes(ADMIN_CAPABILITY)) throw new JobError('Du saknar behörighet.');
  };
  async function ask(
    binding: FollowBinding,
    connectorId: string,
    source: string,
    fact: Fact,
    call: JobCall,
  ): Promise<{ source: JobSource; steps: JobStepDraft[] }> {
    const base = {
      binding: binding.id,
      bindingRevision: bindingRevision(binding),
      connector: connectorId,
      source,
      capability: binding.capability,
    };
    try {
      const answer = await withinBudget(call(binding.capability, { fact }), budget.perSourceMs);
      if (answer === TIMEOUT) return { source: { ...base, status: 'timeout' }, steps: [] };
      if (!Value.Check(FollowResponseSchema, answer))
        return { source: { ...base, status: 'unavailable', reason: 'off-contract' }, steps: [] };
      const problem = answer.steps.map(d => stepProblem(connectorId, d)).find(Boolean);
      if (problem) return { source: { ...base, status: 'unavailable', reason: problem }, steps: [] };
      return {
        source: { ...base, status: 'ok' },
        steps: answer.steps.map((draft, i) => ({
          id: binding.id + '-' + (i + 1),
          binding: binding.id,
          connector: connectorId,
          source,
          draft,
        })),
      };
    } catch {
      return { source: { ...base, status: 'unavailable' }, steps: [] };
    }
  }
  /**
   * The job proposal for one fact, as the actor with their provisioned groups: nothing is written, every binding that is
   * there for them (`applies`) is reported, and no other is named.
   */
  async function assemble(actor: AudiencedActor, fact: Fact, call: JobCall): Promise<JobProposal> {
    await deps.refresh();
    const bindings = await bindingsFor(actor, fact.kind);
    const followers = deps.followers(actor, fact.kind),
      offered = deps.offered(fact.kind);
    const sources: JobSource[] = [],
      pending: Array<Promise<{ source: JobSource; steps: JobStepDraft[] }>> = [];
    for (const b of bindings) {
      const follower = followers.find(f => f.name === b.capability);
      const connectorId = follower?.connectorId ?? connectorOf(b),
        source = follower?.source ?? connectorId;
      const verdict = classify(b, offered, follower);
      if (verdict.status !== 'ok') {
        sources.push({
          binding: b.id,
          bindingRevision: bindingRevision(b),
          connector: connectorId,
          source,
          capability: b.capability,
          status: verdict.status,
          reason: verdict.reason,
        });
        continue;
      }
      pending.push(ask(b, connectorId, source, fact, call));
    }
    const settled = await withinBudget(Promise.all(pending), budget.totalMs);
    const outcomes =
      settled === TIMEOUT
        ? await Promise.all(pending.map(p => withinBudget(p, 0).then(o => (o === TIMEOUT ? undefined : o))))
        : settled;
    const asked = bindings.filter(b => !sources.some(s => s.binding === b.id));
    const steps: JobStepDraft[] = [];
    outcomes.forEach((o, i) => {
      const b = asked[i]!;
      if (!o) {
        const follower = followers.find(f => f.name === b.capability)!;
        sources.push({
          binding: b.id,
          bindingRevision: bindingRevision(b),
          connector: follower.connectorId,
          source: follower.source,
          capability: b.capability,
          status: 'timeout',
        });
        return;
      }
      sources.push(o.source);
      steps.push(...o.steps);
    });
    if (steps.length > JOB_STEPS_MAX) throw new JobError('Ett jobb får innehålla högst tio steg.');
    const proposal = { fact, steps, sources, partial: partial(sources) };
    // Check the whole echo before offering a decision. Leave room for any legal decision id.
    const approval = { decisionId: 'x'.repeat(JOB_DECISION_ID_MAX), proposal };
    if (!Value.Check(JobApprovalInput, approval)) throw new JobError('Jobbet kan inte godkännas i den här formen.');
    if (JSON.stringify(approval).length > JOB_APPROVAL_MAX)
      throw new JobError('Jobbet är för stort för att godkännas.');
    return proposal;
  }
  /** One decision over the proposal's steps; the ledger makes each step its own execution or watch. */
  async function approve(persona: AuthenticatedContext, input: JobApproval) {
    if (!input.proposal.steps.length) throw new JobError('Jobbet har inga steg.');
    const proposal = structuredClone(input.proposal);
    const validate = async () => {
      await persona.authorize();
      await deps.refresh();
      const actor = audiencedActorOf(persona),
        bindings = await bindingsFor(actor, proposal.fact.kind),
        followers = deps.followers(actor, proposal.fact.kind);
      const offered = deps.offered(proposal.fact.kind);
      const stale = (): never => {
        throw new JobError('Förslaget har ändrats. Hämta ett nytt förslag.');
      };
      if (
        bindings.length !== proposal.sources.length ||
        new Set(proposal.sources.map(s => s.binding)).size !== bindings.length
      )
        stale();
      for (const source of proposal.sources) {
        const binding = bindings.find(b => b.id === source.binding);
        if (!binding || source.bindingRevision !== bindingRevision(binding) || source.capability !== binding.capability)
          stale();
        const follower = followers.find(f => f.name === binding!.capability);
        const connector = follower?.connectorId ?? connectorOf(binding!);
        if (source.connector !== connector || source.source !== (follower?.source ?? connector)) stale();
        const verdict = classify(binding!, offered, follower);
        if (
          ['disabled', 'degraded'].includes(source.status) ? verdict.status !== source.status : verdict.status !== 'ok'
        )
          stale();
      }
      for (const step of proposal.steps) {
        const source = proposal.sources.find(s => s.binding === step.binding);
        if (
          !source ||
          source.status !== 'ok' ||
          step.connector !== source.connector ||
          step.source !== source.source ||
          !step.id.startsWith(step.binding + '-') ||
          stepProblem(step.connector, step.draft)
        )
          stale();
      }
      return bindings;
    };
    const bindings = await validate();
    const ceiling = Object.fromEntries(bindings.map(b => [b.id, b.within]));
    const at = deps.clock();
    return deps.ledger.approveJob(
      persona,
      {
        decisionId: input.decisionId,
        scheduleOrigin: at.toISOString(),
        steps: ledgerSteps(proposal.steps, ceiling, at.getTime()),
      },
      async () => {
        await validate();
      },
    );
  }
  /** An administrator binds a follower to a fact kind, or changes the binding; one transaction with its audit row (D23). */
  async function bind(persona: AuthenticatedContext, input: FollowBindingInput & { id?: string; enabled?: boolean }) {
    requireAdmin(persona);
    await persona.authorize();
    const at = deps.clock().toISOString();
    const existing = input.id ? await deps.bindings.read(input.id) : undefined;
    if (input.id && !existing) throw new JobError('Kopplingen finns inte.');
    const binding: FollowBinding = {
      id: existing?.id ?? deps.ids(),
      kind: input.kind,
      capability: input.capability,
      audience: input.audience,
      ...(input.within ? { within: input.within } : {}),
      enabled: input.enabled ?? existing?.enabled ?? true,
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
    };
    return deps.bindings.transaction(async tx => {
      await tx.upsert(binding);
      await tx.audit({
        actor: persona.principal.id,
        action: existing ? 'job.binding_changed' : 'job.binding_added',
        subject: 'binding:' + binding.id,
        at,
        details: {
          kind: binding.kind,
          capability: binding.capability,
          audience: binding.audience,
          within: binding.within ?? null,
          enabled: binding.enabled,
        },
      });
      return binding;
    });
  }
  async function unbind(persona: AuthenticatedContext, id: string) {
    requireAdmin(persona);
    await persona.authorize();
    const at = deps.clock().toISOString();
    const existing = await deps.bindings.read(id);
    if (!existing) throw new JobError('Kopplingen finns inte.');
    await deps.bindings.transaction(async tx => {
      await tx.remove(id);
      await tx.audit({
        actor: persona.principal.id,
        action: 'job.binding_removed',
        subject: 'binding:' + id,
        at,
        details: { kind: existing.kind, capability: existing.capability },
      });
    });
  }
  const bindings = (kind?: string) => deps.bindings.list(kind);
  return { assemble, approve, bind, unbind, bindings };
}
export type JobUsecases = ReturnType<typeof jobUsecases>;
