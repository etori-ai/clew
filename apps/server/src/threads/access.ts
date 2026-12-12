import { CLEW_SOURCE, type Actor, type Registry } from '@clew/connectors';
import {
  isAnswerCard,
  type AboutSubject,
  type AuthenticatedContext,
  type Thread,
  type ThreadMessage,
} from '@clew/contracts';
import type { ConversationCursor, ThreadStore } from './model';
import { standingTopic } from './domain';
import { OWN_CONNECTOR } from './own-connector';

/**
 * Whether a work item is the one a standing task of the assistant's left (D176 item 9): the assistant's own, under a
 * task's topic. Its summary repeats the assistant's answer, so it is sent only while that answer is (D150).
 */
export const isStandingItem = (thread: Pick<Thread, 'kind' | 'connector' | 'topic'>): boolean =>
  thread.kind === 'pushed' && thread.connector === OWN_CONNECTOR && thread.topic.startsWith(standingTopic(''));

type AuthorityRegistry = Pick<Registry, 'visible' | 'allowed' | 'connector'>;
type AccessRegistry = AuthorityRegistry & Pick<Registry, 'stands'>;
/** Conservative snapshot policy: historical source content requires its original authority today. */
export function visibleThread(
  registry: AuthorityRegistry,
  actor: Actor & Partial<Pick<AuthenticatedContext, 'authorizationVersion'>>,
  thread: Thread,
) {
  if (thread.kind === 'pushed') {
    if (!registry.visible(actor, thread.connector)) return false;
    // The version binds the full person/grant, including unit and role. Never adopt historical source content
    // into a new authority. Core-owned cards retain their own access rules; source snapshots fail closed.
    if (thread.sourceAuthorization) {
      if (thread.sourceAuthorization !== actor.authorizationVersion) return false;
    } else if (registry.connector(thread.connector)?.kind !== 'core') return false;
  }
  return thread.messages.every(message => answerAuthorized(registry, actor, thread, message));
}
/**
 * Whether one message of a thread is the actor's to read under their authority today: an answer made under another
 * unit, role or set of capabilities, or from a connector or a read they no longer have, is not.
 */
function answerAuthorized(
  registry: AuthorityRegistry,
  actor: Actor & Partial<Pick<AuthenticatedContext, 'authorizationVersion'>>,
  thread: Pick<Thread, 'kind'>,
  message: ThreadMessage,
) {
  if (message.role !== 'assistant') return true;
  const access = message.meta?.access;
  // Old generated prose has no complete provenance. Keep it in storage, but never reuse it as authorized context.
  if (thread.kind === 'question' && !access) return false;
  return (
    !access ||
    (access.authorizationVersion === actor.authorizationVersion &&
      access.connectors.every(id => registry.visible(actor, id)) &&
      access.capabilities.every(name => !!registry.allowed(actor, name)))
  );
}
/** One subject as it is asked once, however many answers name it: the same person or unit read under the same relations. */
const subjectKey = (subject: AboutSubject) =>
  [subject.entity, subject.id, [...subject.admits].sort().join(',')].join('\u0000');
/**
 * An answer the reader may not have again (D150), as it is sent: its place in the conversation and nothing of what it
 * said. No text, no rows, no sources, no card and no record of what it read, so nothing of the person it was about
 * leaves the server, and nothing later, a model's context included, is built on it.
 */
const withheld = (message: ThreadMessage): ThreadMessage => ({
  id: message.id,
  role: message.role,
  body: '',
  createdAt: message.createdAt,
  // Whom the conversation is with is its state, and names another system's assistant only: that a question was handed
  // back to Clew stays said, so the next question is still Clew's to answer.
  meta: { withheld: 'about', ...(message.meta?.handedBack ? { handedBack: message.meta.handedBack } : {}) },
});
/**
 * Who a saved answer is about decides whether it is shown again (D150). The authorization fingerprint of
 * `visibleThread` says that the reader is who they were: the same unit, role and capabilities. It does not say that
 * the people they read about are still theirs to read about: a report who has another manager now, or has left, changes
 * nothing of the manager's own authority. So each answer keeps whom its reads were about, by Clew's own key and with
 * the relations those reads admitted, and it is sent only while the reader stands to every one of them as one of those
 * relations today, asked of the directory once for all the threads of a read. An answer that fails is withheld by
 * itself: the conversation, its questions and every answer that is not about the person stand. An answer about more
 * people than Clew could record is withheld from everyone. A directory that cannot be read fails the read: never
 * "show it".
 */
export async function withholding<T extends Thread>(
  registry: Pick<Registry, 'stands'>,
  actor: Actor,
  threads: readonly T[],
): Promise<T[]> {
  const asked = new Map<string, AboutSubject>();
  let any = false;
  for (const thread of threads)
    for (const message of thread.messages) {
      const access = message.role === 'assistant' ? message.meta?.access : undefined;
      if (!access?.about?.length && !access?.aboutMore) continue;
      any = true;
      for (const subject of access.about ?? []) asked.set(subjectKey(subject), subject as AboutSubject);
    }
  if (!any) return [...threads];
  const subjects = [...asked.values()],
    answers = await registry.stands(actor, subjects),
    stands = new Map(subjects.map((subject, index) => [subjectKey(subject), answers[index] === true]));
  return threads.map(thread => {
    let changed = false;
    const messages = thread.messages.map(message => {
      const access = message.role === 'assistant' ? message.meta?.access : undefined;
      const shown =
        !access?.aboutMore && (access?.about ?? []).every(subject => stands.get(subjectKey(subject as AboutSubject)));
      if (shown) return message;
      changed = true;
      return withheld(message);
    });
    if (!changed) return thread;
    // The work item a standing task of the assistant's left repeats its answer as a card made from an answer does.
    const card = isAnswerCard(thread) || isStandingItem(thread);
    // A work item a source pushed keeps its own summary and rows: they are the source's, not an answer's.
    if (thread.kind !== 'question' && !card) return { ...thread, messages };
    // A conversation's summary is the text of one of its answers, and a card made from an answer keeps that answer's.
    // It is sent only as the text of an answer that is still shown: a later message at the side, or a reminder on the
    // card, is the newest message without being the one the summary repeats.
    const shown = new Set(messages.filter(m => m.role === 'assistant' && !m.meta?.withheld).map(m => m.body));
    const summary = shown.has(thread.summary) ? thread.summary : '';
    // A card made from an answer draws the answer's sources as its rows and the first of them as its button: with the
    // answer withheld it keeps its place under the question it was made from, and nothing of what the answer cited.
    const answer = messages.find(message => message.role === 'assistant');
    if (!answer?.meta?.withheld) return { ...thread, messages, summary };
    // The first answer is the one the thread was made from. A card keeps its sources as rows; a conversation keeps the
    // systems that answered as its source. Neither is sent without it.
    return card
      ? { ...thread, messages, summary, items: [], actions: [] }
      : { ...thread, messages, summary, trigger: { ...thread.trigger, source: CLEW_SOURCE } };
  });
}
/**
 * A thread as a request that changed it answers with it (D150): what a read of it sends, for a thread the use case has
 * in hand. Each answer is asked about as on a read. An answer that is not the person's to read under their authority
 * today, made from a connector or a read they no longer have, is withheld the same way: a read would not send the
 * thread at all, and the change the request made stands.
 */
export async function sentAsRead<T extends Thread>(
  registry: AccessRegistry,
  actor: Actor & Partial<Pick<AuthenticatedContext, 'authorizationVersion'>>,
  thread: T,
): Promise<T> {
  const closed = new Set(thread.messages.filter(m => !answerAuthorized(registry, actor, thread, m)).map(m => m.id));
  if (!closed.size) return (await withholding(registry, actor, [thread]))[0]!;
  // Told as about more than can be asked: `withholding` then blanks it, with the summary or the rows that repeat it.
  const marked = {
    ...thread,
    messages: thread.messages.map(message =>
      closed.has(message.id)
        ? {
            ...message,
            meta: {
              ...message.meta,
              access: {
                connectors: [],
                capabilities: [],
                authorizationVersion: actor.authorizationVersion ?? '',
                ...message.meta?.access,
                aboutMore: true as const,
              },
            },
          }
        : message,
    ),
  };
  return (await withholding(registry, actor, [marked]))[0]!;
}

/**
 * A use case that answers with a thread it read from a store of its own, bound to the boundary (D150): the thread is
 * sent as the person may read it now. The calendar's requests answer with the planning card as stored, and a card may
 * hold a reply about somebody.
 */
export const answeredAsRead =
  (registry: AccessRegistry) =>
  <A extends unknown[], T extends Thread | undefined>(use: (persona: AuthenticatedContext, ...rest: A) => Promise<T>) =>
  async (persona: AuthenticatedContext, ...rest: A): Promise<T> => {
    const thread = await use(persona, ...rest);
    return thread ? ((await sentAsRead(registry, persona, thread)) as T) : thread;
  };

/** Shared read boundary for stream, chips, objects, suggestions, history and model context. */
export function threadAccess(store: ThreadStore, registry: AccessRegistry) {
  return {
    async list(actor: Actor & Partial<Pick<AuthenticatedContext, 'authorizationVersion'>>, now: string) {
      return withholding(
        registry,
        actor,
        (await store.listThreads(actor.id, now)).filter(thread => visibleThread(registry, actor, thread)),
      );
    },
    async read(actor: Actor & Partial<Pick<AuthenticatedContext, 'authorizationVersion'>>, id: string) {
      const thread = await store.readThread(actor.id, id);
      return thread && visibleThread(registry, actor, thread)
        ? (await withholding(registry, actor, [thread]))[0]
        : undefined;
    },
    /**
     * Alla samtal (WD-L1): up to `limit` of the person's conversations they may see now, the latest activity first,
     * from `after` on. One they may no longer see is passed over and the store read on, `CONVERSATION_READS` times at
     * most, so a page is short only where nothing more is stored or the reads ran out; `next` then still says more
     * may follow.
     */
    async conversations(
      actor: Actor & Partial<Pick<AuthenticatedContext, 'authorizationVersion'>>,
      after: ConversationCursor | undefined,
      limit: number,
    ): Promise<{ threads: Thread[]; next: ConversationCursor | null }> {
      const shown: Thread[] = [];
      let cursor = after;
      for (let read = 0; read < CONVERSATION_READS && shown.length < limit; read++) {
        const page = await store.listConversations(actor.id, {
          ...(cursor ? { after: cursor } : {}),
          limit: limit - shown.length,
        });
        shown.push(
          ...(await withholding(
            registry,
            actor,
            page.threads.filter(thread => visibleThread(registry, actor, thread)),
          )),
        );
        cursor = page.next ?? undefined;
        if (!page.next) break;
      }
      return { threads: shown, next: cursor ?? null };
    },
  };
}
/** How many times one page of Alla samtal reads the store at most, passing over conversations the person may not see. */
const CONVERSATION_READS = 4;
