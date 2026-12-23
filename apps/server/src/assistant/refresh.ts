import {
  refreshRefusal,
  type AuthenticatedContext,
  type ConversationInput,
  type ConversationResponse,
  type RefreshAnswerInput,
  type RefreshRefusal,
  type Thread,
} from '@clew/contracts';
import { InputError } from '../context';
import type { threadAccess } from '../threads/access';
import type { ConverseOptions, TurnObserver } from './turn';

/**
 * "Uppdatera svaret" (D181): a person asks for a fresh answer to an earlier answer of Clew's own assistant, in the same
 * conversation. It is an ordinary turn under the usual turn key that may only read (`ConverseOptions.refresh`, enforced
 * in `turn.ts`), asked with the first question's words and nothing that came with them. The earlier answer is never
 * changed, whatever comes of the turn.
 */

/** Why an answer is not refreshed, as the person reads it (`refreshRefusal`). */
export const REFRESH_REFUSED: Record<RefreshRefusal, string> = {
  missing: 'Svaret finns inte i samtalet och kan inte uppdateras.',
  handover: 'Svaret bygger på en assistent i ett annat system och kan inte uppdateras här. Ställ frågan igen.',
  action: 'Svaret gäller en åtgärd och kan inte uppdateras. Ställ frågan igen om du vill börja om.',
  attached:
    'Frågan ställdes om något som var bifogat eller öppet, och det följer inte med när svaret uppdateras. Ställ frågan igen.',
  evidence: 'Det går inte att se vad svaret bygger på, så det kan inte uppdateras. Ställ frågan igen.',
};
/** The model did not answer. */
export const REFRESH_FAILED = 'Svaret kunde inte uppdateras. Det tidigare svaret står kvar. Försök igen om en stund.';
/** The turn read nothing that answered, so nothing in it is fresh. */
export const REFRESH_UNREAD =
  'Svaret kunde inte uppdateras, för inga aktuella uppgifter gick att läsa. Det tidigare svaret står kvar.';

/**
 * The conversation as it stood when the question of the answer `of` was first asked. An answer that is itself a refresh
 * leads back to the one it refreshed, so the model never hears an earlier answer to the same question.
 */
export function beforeQuestion(messages: Thread['messages'], of: string): Thread['messages'] {
  let question = messages.length;
  // Each step leads to an earlier message, so the walk ends.
  for (let answer: string | undefined = of; answer; answer = messages[question]?.meta?.refreshOf) {
    const at = messages.findIndex(m => m.id === answer);
    if (at < 1 || at > question) break;
    question = at - 1;
  }
  return messages.slice(0, question);
}

export function refreshPath(
  access: Pick<ReturnType<typeof threadAccess>, 'read'>,
  converse: (
    persona: AuthenticatedContext,
    input: ConversationInput,
    observer: TurnObserver,
    opts: ConverseOptions,
  ) => Promise<ConversationResponse>,
) {
  return async function refresh(
    persona: AuthenticatedContext,
    { conversationId, answerId, turn }: RefreshAnswerInput,
    observer: Pick<TurnObserver, 'emit' | 'signal'> = {},
  ): Promise<ConversationResponse> {
    // Read as the person may read it now: an answer withheld from them keeps no evidence, and is refused by it.
    const thread = await access.read(persona, conversationId);
    if (thread?.kind !== 'question') throw new InputError('Samtalet finns inte.');
    const refused = refreshRefusal(thread, answerId);
    if (refused) throw new InputError(REFRESH_REFUSED[refused]);
    const text = thread.messages[thread.messages.findIndex(m => m.id === answerId) - 1]!.body;
    return converse(persona, { text, conversationId, turn }, observer, { refresh: { of: answerId } });
  };
}
