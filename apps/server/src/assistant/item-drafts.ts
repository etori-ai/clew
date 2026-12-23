import { Value } from 'typebox/value';
import {
  ASK_QUERY_MAX,
  AskSearchOutputSchema,
  type AboutSubject,
  type AuthenticatedContext,
  type ConversationResponse,
  type MessageMeta,
  type Thread,
} from '@clew/contracts';
import type { ThreadTx } from '../threads/model';
import type { threadAccess } from '../threads/access';
import type { AssistantDeps } from './ports';
import { draftableActions, saidIn, standingDraft, type DraftableAction } from './drafts';

export type StartedItem = { threadId: string; capability: string; input: Record<string, unknown> };
type ItemDraft = {
  draft?: NonNullable<ConversationResponse['draft']>;
  forslag?: { threadId: string };
  about?: AboutSubject[];
  aboutMore?: true;
};

/** Resolve the same fields for the decision check and for the draft presented to the person.
 * Each resolution reads the item again because a decision may have changed it between the two.
 */
export function itemDrafts(
  deps: Pick<AssistantDeps, 'registry' | 'run' | 'log' | 'clock'>,
  access: Pick<ReturnType<typeof threadAccess>, 'read'>,
) {
  /**
   * The action with the answers its source knows for what was said in this turn (D163): each text ask that declares a
   * search, and was answered, is searched once for that answer, as the person and for the model. An answer said as one
   * of the matches becomes its value, and any other, one that matched nothing included, is told to the model, which
   * asks the person. A source that does not answer, or a search closed to the assistant, adds nothing: the answer stands.
   */
  async function withSearched(
    persona: AuthenticatedContext,
    action: DraftableAction,
    said: Record<string, unknown>,
  ): Promise<DraftableAction> {
    const searched: NonNullable<DraftableAction['searched']> = {};
    for (const ask of action.asks) {
      const query = said[ask.property];
      if (ask.kind !== 'text' || !ask.search || typeof query !== 'string') continue;
      const words = query.trim().slice(0, ASK_QUERY_MAX);
      if (!words) continue;
      let found: unknown;
      try {
        found = await deps.run(persona, ask.search, { query: words }, { caller: 'assistant', forModel: true });
      } catch (e) {
        deps.log('assistant: a search for an answer was not made', e);
        continue;
      }
      if (!Value.Check(AskSearchOutputSchema, found)) continue;
      searched[ask.property] = { options: found.options, ...(found.more ? { more: true } : {}) };
    }
    return { ...action, searched };
  }

  async function resolve(
    persona: AuthenticatedContext,
    started: StartedItem,
    history: Thread['messages'],
    now?: string,
  ) {
    const thread = await access.read(persona, started.threadId);
    if (!thread) return {};
    const action = draftableActions(deps.registry, persona, thread)[0];
    if (!action) return { thread };
    const before = history
      .filter(m => {
        const d = m.meta?.draft;
        return d?.kind === 'action' && d.threadId === thread.id && d.actionId === action.id;
      })
      .at(-1);
    const known = await withSearched(persona, action, started.input);
    const standing = standingDraft(
      known,
      started.input,
      saidIn(before?.meta?.draft),
      now ?? deps.clock().toISOString(),
    );
    return { thread, action, before, standing };
  }

  async function standingOf(persona: AuthenticatedContext, started: StartedItem, history: Thread['messages'] = []) {
    const { thread, standing } = await resolve(persona, started, history);
    if (!standing) return { whole: !!thread, values: {} as Record<string, string> };
    return { standing, whole: !standing.missing.length && !standing.unlisted.length, values: standing.values };
  }

  /**
   * The draft a started work item is shown with. What the assistant gave the propose is the person's to review: where
   * the item's action asks for a property of the same name, the value is the draft of that ask, checked as the decision
   * checks it and opened in the action's own dialog, where the person can change it (D112 item 8). A value that does
   * not pass is left out, and what is still missing is asked there. A draft of the same action on the same item earlier
   * in the conversation is what was said before: its values stand where this turn says nothing else. Where neither says
   * anything, the one answer the item's source suggests for the ask stands (D162). Nothing is sent from here.
   */
  async function startedDraft(
    persona: AuthenticatedContext,
    started: StartedItem,
    now: string,
    history: Thread['messages'] = [],
  ): Promise<ItemDraft> {
    const { thread, action, before, standing } = await resolve(persona, started, history, now);
    if (!thread) return {};
    if (!standing || !action) return { forslag: { threadId: thread.id } };
    const { values, kept: stands, suggested } = standing;
    const fromSource = suggested.map(ask => ask.property);
    // D150: a draft that stands on a value of an earlier answer's draft is about whom that answer was about. One whose
    // every value was said anew stands on none of it.
    const kept = stands ? before?.meta?.access : undefined;
    const inherit = {
      ...(kept?.about?.length ? { about: kept.about as AboutSubject[] } : {}),
      ...(kept?.aboutMore ? { aboutMore: true as const } : {}),
    };
    return Object.keys(values).length
      ? {
          draft: {
            kind: 'action',
            threadId: thread.id,
            actionId: action.id,
            values,
            ...(fromSource.length ? { fromSource } : {}),
            thread,
          },
          ...inherit,
        }
      : { forslag: { threadId: thread.id } };
  }

  return { startedDraft, standingOf };
}

/**
 * The draft of an action written on its work item, in the transaction that writes the answer it came with: a message
 * of the item's that carries the answers (`MessageMeta.draft`), which the item's own form opens with wherever the item
 * is read, and the audit row `thread.drafted`. Nothing is sent, and the item's state is as it was.
 */
export async function writeItemDraft(
  tx: ThreadTx,
  persona: AuthenticatedContext,
  draft: NonNullable<ItemDraft['draft']> & { actionId: string },
  written: { conversationId: string; at: string; access: MessageMeta['access'] },
): Promise<void> {
  const label = draft.thread.actions.find(a => a.id === draft.actionId)?.label;
  await tx.addMessage(draft.threadId, {
    role: 'assistant',
    at: written.at,
    body: `Utkast från ett samtal${label ? `: ${label}` : ''}. Inget är skickat förrän du trycker på knappen i ärendet.`,
    meta: {
      // As an answer copied into an item keeps it (`reply`): the record of whom it is about, where it is about anybody.
      ...(written.access?.about?.length || written.access?.aboutMore ? { access: written.access } : {}),
      draft: {
        kind: 'action',
        threadId: draft.threadId,
        actionId: draft.actionId,
        ...(draft.values ? { values: draft.values } : {}),
        ...(draft.fromSource ? { fromSource: draft.fromSource } : {}),
      },
    },
  });
  await tx.writeAudit({
    actor: persona.principal.id,
    action: 'thread.drafted',
    subject: 'thread:' + draft.threadId,
    at: written.at,
    details: {
      action: draft.actionId,
      asks: Object.keys(draft.values ?? {}),
      conversation: written.conversationId,
      by: 'assistant',
    },
  });
}
