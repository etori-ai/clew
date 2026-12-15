import type { AuthenticatedContext, Thread } from '@clew/contracts';
import type { AuditEntry, ProposalRecord, Team } from '../model';
import { InputError } from '../../../context';
import { hasDecline, nextCheck, obligationPlan, waitingOnInvitee } from './obligation';

export interface FollowupPolicy {
  threadId: string;
  personId: string;
  unitId: string;
  authorizationVersion: string;
  executionId: string;
  proposalIds: string[];
  maxReminders: number;
  afterWorkdays: number;
  expiresAt: string;
  state: 'active' | 'blocked' | 'cancelled' | 'finished';
  reason: string | null;
}
export interface FollowupSnapshot {
  policy?: FollowupPolicy;
  thread: Thread;
  proposals: ProposalRecord[];
  timer?: { generation: number; dueAt: string; state: string };
}
export interface FollowupTx {
  load(threadId: string): Promise<FollowupSnapshot | undefined>;
  save(policy: FollowupPolicy): Promise<void>;
  schedule(policy: FollowupPolicy, dueAt: string, at: string): Promise<void>;
  stop(threadId: string, at: string, reason: string): Promise<void>;
  deliver(personId: string, proposal: ProposalRecord, ordinal: number, sender: string, at: string): Promise<void>;
  recordReminder(proposal: ProposalRecord, at: string): Promise<void>;
  returnThread(threadId: string, at: string, reason: string): Promise<void>;
  audit(entry: AuditEntry): Promise<void>;
}
export interface FollowupStore {
  read(threadId: string): Promise<FollowupSnapshot | undefined>;
  transaction<T>(fn: (tx: FollowupTx) => Promise<T>): Promise<T>;
}
export function followupUsecases(deps: {
  store: FollowupStore;
  current(id: string): Promise<AuthenticatedContext | undefined>;
  /** Who may receive a reminder: the manager's team (D96 item 3). */
  team: Team;
  /** Only invitations positively observed as still awaiting a final response. */
  readReplies(id: string): Promise<{ pending: readonly string[] }>;
  clock: () => Date;
}) {
  const { store, clock } = deps;
  async function fire(threadId: string, generation: number) {
    const start = await store.read(threadId),
      policy = start?.policy,
      at = clock().toISOString();
    if (
      !policy ||
      policy.state !== 'active' ||
      start?.timer?.generation !== generation ||
      start.timer.state !== 'active' ||
      start.timer.dueAt > at
    )
      return;
    const persona = await deps.current(policy.personId);
    // What could not be read at this check (DE-L1): the replies or the team. The check goes on without it and the next
    // is scheduled as always, so a calendar or a directory that does not answer now never ends the follow-up: the thread
    // still comes back to the manager at the deadline or the policy's end, and a reminder not sent waits for the next.
    let pending = new Set<string>();
    const unread: string[] = [];
    let allowed =
      !!persona && persona.unitId === policy.unitId && persona.authorizationVersion === policy.authorizationVersion;
    if (allowed) {
      try {
        await persona!.authorize();
      } catch {
        allowed = false;
      }
      if (allowed) {
        try {
          pending = new Set((await deps.readReplies(threadId)).pending);
        } catch {
          unread.push('replies');
        }
        try {
          await persona!.authorize();
        } catch {
          allowed = false;
        }
      }
    }
    const members = allowed
      ? await deps.team(persona!).catch(() => {
          unread.push('team');
          return [];
        })
      : [];
    await store.transaction(async tx => {
      const current = await tx.load(threadId);
      if (
        !current?.policy ||
        current.policy.state !== 'active' ||
        current.timer?.generation !== generation ||
        current.timer.state !== 'active'
      )
        return;
      if (!allowed) {
        await tx.save({ ...current.policy, state: 'blocked', reason: 'authority-revoked' });
        await tx.stop(threadId, at, 'authority-revoked');
        await tx.returnThread(threadId, at, 'authority-revoked');
        await tx.audit({
          actor: 'assistant:obligation',
          action: 'obligation.blocked',
          subject: `thread:${threadId}`,
          at,
          details: { generation, reason: 'authority-revoked' },
        });
        return;
      }
      const { proposalIds } = current.policy;
      const invitations = current.proposals.filter(p => proposalIds.includes(p.id));
      if (current.policy.expiresAt <= at) {
        await tx.save({ ...current.policy, state: 'finished', reason: 'expired' });
        await tx.stop(threadId, at, 'expired');
        if (!hasDecline(invitations)) await tx.returnThread(threadId, at, 'expired');
        await tx.audit({
          actor: 'assistant:obligation',
          action: 'obligation.returned',
          subject: `thread:${threadId}`,
          at,
          details: { generation, reason: 'expired' },
        });
        return;
      }
      // Do not infer success or send follow-ups while source effects or compensation remain uncertain.
      if (current.thread.execution && ['pending', 'running', 'unknown'].includes(current.thread.execution.state)) {
        await tx.schedule(current.policy, nextCheck(at), at);
        await tx.audit({
          actor: 'assistant:obligation',
          action: 'obligation.waiting_for_evidence',
          subject: `thread:${threadId}`,
          at,
          details: { generation },
        });
        return;
      }
      const plan = obligationPlan(at, invitations);
      if (plan.action === 'return') {
        await tx.save({ ...current.policy, state: 'finished' });
        await tx.stop(threadId, at, 'finished');
        // readReplies has already written the manager's choice and explanation for a decline.
        if (plan.why !== 'declined') await tx.returnThread(threadId, at, plan.why);
        await tx.audit({
          actor: 'assistant:obligation',
          action: 'obligation.returned',
          subject: `thread:${threadId}`,
          at,
          details: { generation, waiting: plan.due.length },
        });
        return;
      }
      const delivered: string[] = [];
      if (!unread.includes('replies') && invitations.some(p => waitingOnInvitee(p) && !pending.has(p.id)))
        unread.push('replies');
      for (const p of plan.due) {
        const member = members.find(m => m.personId === p.participant.personId);
        if (!pending.has(p.id) || !member || p.reminders >= current.policy.maxReminders) continue;
        await tx.deliver(member.personId, p, p.reminders + 1, persona!.name, at);
        await tx.recordReminder(p, at);
        delivered.push(p.id);
      }
      await tx.schedule(current.policy, plan.next, at);
      await tx.audit({
        actor: 'assistant:obligation',
        action: 'obligation.checked',
        subject: `thread:${threadId}`,
        at,
        details: { generation, delivered, maxReminders: policy.maxReminders, ...(unread.length ? { unread } : {}) },
      });
    });
  }
  async function remindNow(persona: AuthenticatedContext, threadId: string) {
    await persona.authorize();
    const at = clock().toISOString(),
      members = await deps.team(persona);
    await store.transaction(async tx => {
      const current = await tx.load(threadId);
      if (!current || current.policy?.personId !== persona.id)
        throw new InputError('Ärendet saknar en godkänd uppföljningsplan.');
      if (current.thread.execution && ['pending', 'running', 'unknown'].includes(current.thread.execution.state))
        throw new InputError('Invänta kalenderns besked först.');
      const waiting = current.proposals.filter(p => current.policy!.proposalIds.includes(p.id) && waitingOnInvitee(p));
      const eligible = waiting.filter(p => p.reminders < current.policy!.maxReminders);
      if (!eligible.length) throw new InputError('Den godkända gränsen för påminnelser är nådd.');
      const legacy = current.policy.state === 'blocked' && current.policy.reason === 'legacy-unverified';
      if (
        current.policy.expiresAt <= at ||
        current.policy.state === 'cancelled' ||
        current.policy.state === 'finished' ||
        (!legacy &&
          (current.policy.unitId !== persona.unitId ||
            current.policy.authorizationVersion !== persona.authorizationVersion))
      )
        throw new InputError('Uppföljningsplanen gäller inte längre.');
      const delivered: string[] = [];
      for (const p of eligible) {
        const member = members.find(m => m.personId === p.participant.personId);
        if (!member) continue;
        await tx.deliver(member.personId, p, p.reminders + 1, persona.name, at);
        await tx.recordReminder(p, at);
        delivered.push(p.id);
      }
      if (!delivered.length) throw new InputError('Ingen mottagare hör längre till din enhet.');
      await tx.audit({
        actor: persona.principal.id,
        action: 'obligation.reminded',
        subject: `thread:${threadId}`,
        at,
        details: {
          proposals: delivered,
          maxReminders: current.policy.maxReminders,
          legacy,
          automaticPolicyResumed: false,
        },
      });
    });
    return (await store.read(threadId))!.thread;
  }
  return { fire, remindNow, hasPolicy: async (threadId: string) => !!(await store.read(threadId))?.policy };
}
