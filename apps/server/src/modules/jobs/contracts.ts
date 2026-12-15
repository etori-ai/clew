import { Type, type Static } from 'typebox';
import { ConnectorAudienceSchema, JOB_DECISION_ID, JOB_STEP_ID, JOB_STEPS_MAX } from '@clew/contracts';
import { FactEnvelopeSchema, FactKindName, StepDraftSchema } from '@clew/connectors/protocol';

/**
 * Jobs (D55): one event, work in several systems, assembled from what connectors declare and approved once. The fact is
 * Clew's envelope; a step draft is the follower's answer; a binding is the administrator's decision that this follower
 * runs for this fact kind in this installation (D23: in the database, default deny, no restart).
 */
export const FactSchema = FactEnvelopeSchema.properties.fact;
export type Fact = Static<typeof FactSchema>;
export type StepDraft = Static<typeof StepDraftSchema>;
export const CapabilityName = Type.String({ pattern: '^[a-z][a-z0-9-]*\\.[a-zA-Z][a-zA-Z0-9]*$', maxLength: 80 });
export const FollowBindingInputSchema = Type.Object(
  {
    kind: FactKindName,
    capability: CapabilityName,
    audience: ConnectorAudienceSchema,
    /** For a watch step: the window the follower's `within` may not exceed; absent means the follower's own. */
    within: Type.Optional(Type.String({ pattern: '^P(?!$)(\\d+D)?(T(?=\\d)(\\d+H)?(\\d+M)?)?$' })),
  },
  { additionalProperties: false },
);
export type FollowBindingInput = Static<typeof FollowBindingInputSchema>;
export interface FollowBinding extends FollowBindingInput {
  id: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
// A job (D55): the fact Clew fans out, and the proposal the person approves once, echoed back as it was assembled; the ledger re-authorizes every step.
export const JOB_APPROVAL_MAX = 64_000;
export const JobApprovalInput = Type.Object(
  {
    decisionId: Type.String({ pattern: JOB_DECISION_ID.source }),
    proposal: Type.Object(
      {
        fact: FactSchema,
        steps: Type.Array(
          Type.Object(
            {
              id: Type.String({ pattern: JOB_STEP_ID.source }),
              binding: Type.String({ minLength: 1, maxLength: 80 }),
              connector: Type.String({ maxLength: 80 }),
              source: Type.String({ maxLength: 80 }),
              draft: StepDraftSchema,
            },
            { additionalProperties: false },
          ),
          { maxItems: JOB_STEPS_MAX },
        ),
        sources: Type.Array(
          Type.Object(
            {
              binding: Type.String(),
              bindingRevision: Type.String({ minLength: 1, maxLength: 200 }),
              connector: Type.String(),
              source: Type.String(),
              capability: Type.String(),
              status: Type.Union([
                Type.Literal('ok'),
                Type.Literal('timeout'),
                Type.Literal('unavailable'),
                Type.Literal('degraded'),
                Type.Literal('disabled'),
              ]),
              reason: Type.Optional(Type.String()),
            },
            { additionalProperties: false },
          ),
          { maxItems: 50 },
        ),
        partial: Type.Boolean(),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);
export type JobApproval = Static<typeof JobApprovalInput>;
export type JobProposal = JobApproval['proposal'];
export type JobSource = JobProposal['sources'][number];
export type JobStepDraft = JobProposal['steps'][number];
export class JobError extends Error {}
