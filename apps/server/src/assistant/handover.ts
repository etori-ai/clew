import {
  ASK_ANSWER_MAX,
  ASK_SOURCES_MAX,
  type AssistantAskSource,
  type AuthenticatedContext,
  type ConversationInput,
  type ConversationResponse,
  type Handover,
  type HandoverAssistant,
  type MessageMeta,
  type TurnEvent,
  type TurnStep,
  handoversOf,
  withHandover,
} from '@clew/contracts';
import { askRefusal, CapabilityError } from '@clew/connectors';
import { InputError } from '../context';
import { isStandingItem, threadAccess } from '../threads/access';
import { HandoverHeld, TurnStopped } from './domain';
import { peopleInTurn } from './people';
import { matchCards } from './router';
import type { AssistantDeps } from './ports';
import { clippedTitle } from './title';

/** The step a handed-over turn shows while the other system's assistant answers; no capability of that name exists. */
export const HANDOVER_STEP = 'clew.handover';
const connectorOf = (assistant: string) => assistant.slice(0, assistant.indexOf(':'));
/** The most assistants Clew's model is told of in one turn; with more, the source's own finding read is the way. */
export const ROUTABLE_MAX = 12;
/** One assistant as the model's prompt lists it: the id the tool takes, its name, its system and what it is for. */
export const assistantLine = (a: HandoverAssistant) =>
  `${a.id}: ${a.name} i ${a.source}${a.description ? `. ${a.description}` : ''}`;

/**
 * One turn handed to an assistant of another system (the assistants profile). The person chose it: `input.assistant`
 * is their pick in the composer, never something a model decided, and Clew's own model is not asked in the turn at all.
 * What leaves Clew is the person's text, unchanged, and nothing else of the conversation; the answer is stored and
 * shown as that assistant's own, unchanged. The whole assistant answers there, with its own instructions, knowledge
 * and tools, so nothing here reads its knowledge or rewrites what it said.
 *
 * A conversation is handed to at most one assistant, and keeps the source's key for the conversation there, so a
 * follow-up continues it. When the source refuses or does not answer, the turn says so in Clew's words, by the kind of
 * failure and never in the words of the error, which may be the connector's own (`askRefusal`), and is marked `failed`:
 * Clew never answers in the assistant's name. The answer names its connector as what it was written from
 * (`MessageMeta.basis`), so once the administrator closes that connector to the assistant, Clew's own model no longer
 * hears it in the conversation (D122 item 4). The two messages, the conversation's state and the audit row
 * (`conversation.handed`: which assistant, new or continued, how many sources, never a word of either text) commit
 * together; a turn the person stops writes nothing here, though the source may already hold the question. A turn the
 * source answered whose write then fails records `conversation.failed` separately. A keyed question is reserved
 * before the source call, including when no transcript can be committed or the process stops.
 */
export function handoverPath(
  deps: AssistantDeps,
  written: (
    persona: AuthenticatedContext,
    key: string,
    input: ConversationInput,
  ) => Promise<ConversationResponse | undefined>,
) {
  const { store, registry, clock, ids } = deps;
  const access = threadAccess(store, registry);
  return async function handOver(
    persona: AuthenticatedContext,
    input: ConversationInput,
    observer: { emit?: (event: TurnEvent) => void; signal?: AbortSignal; offers?: boolean } = {},
  ): Promise<ConversationResponse> {
    // Clew's own assistant suggested this assistant and the person said yes (D125 item 11): the turn says so.
    const routed = input.suggested === true;
    // Asked in the panel beside the conversation: the exchange is drawn there.
    const side = input.side === true;
    const outside = deps.handover;
    const picked = input.assistant;
    if (!outside || !picked) throw new InputError('Det finns ingen assistent att lämna frågan till.');
    // Nothing of the conversation follows the question until what may leave Clew is marked by its source.
    if (input.chips?.length) throw new InputError('Det går inte att skicka med något till assistenten.');
    const existing = input.conversationId ? await access.read(persona, input.conversationId) : undefined;
    if (input.conversationId && (!existing || existing.kind !== 'question'))
      throw new InputError('Samtalet finns inte.');
    // A conversation keeps one exchange with each assistant asked in it: a question to one asked before continues the
    // conversation its source keeps, and another assistant starts its own.
    const mine = handoversOf(existing?.handover).find(h => h.assistant === picked);
    // Whom the person is asking, as the source names it now; an assistant already asked here keeps the name it had if
    // the source cannot be listed this moment, and the registry still checks the assistant before the question goes.
    const listed: HandoverAssistant | undefined =
      (await outside.list(persona)).find(a => a.id === picked) ??
      (mine ? { id: picked, name: mine.name, source: mine.source } : undefined);
    if (!listed) throw new InputError('Assistenten finns inte längre.');
    // Before the words leave Clew (D125 item 13): a question that names someone the person manages, or one of their
    // open cards, is most likely meant for Clew, and what it says is not another system's to have by mistake. It is
    // held and the person is asked, by what Clew can tell without a model. Their answer, sent with `confirmed`, lets
    // it through, and is recorded. The cards are those a question names in Clew's own turn: the item a standing task
    // left is the assistant's answer under what the person asked it to do, and holds nothing (D176 item 9).
    if (!input.confirmed) {
      const named = (await peopleInTurn(deps, persona, input.text, [])).named.length > 0;
      const carded =
        !named &&
        matchCards(
          input.text,
          (await access.list(persona, clock().toISOString())).filter(
            t => t.state === 'open' && t.kind === 'pushed' && !isStandingItem(t),
          ),
        ).length > 0;
      if (named || carded) {
        if (!observer.offers) throw new InputError('Frågan nämner något som hör hemma här och skickas inte vidare.');
        throw new HandoverHeld(listed, named ? 'person' : 'card');
      }
    }
    const emit = (event: TurnEvent) => {
      try {
        observer.emit?.(event);
      } catch {
        /* a listener never breaks the turn */
      }
    };
    const step: Omit<TurnStep, 'status'> = {
      id: 'steg-1',
      capability: HANDOVER_STEP,
      title: `Frågar ${listed.name}`,
      source: listed.source,
    };
    const started = clock().getTime();
    const took = () => Math.max(0, clock().getTime() - started);
    if (observer.signal?.aborted) throw new TurnStopped();
    if (input.turn && !(await store.claimHandover(input.turn, persona.id))) {
      const committed = await written(persona, input.turn, input);
      if (committed) return committed;
      throw new InputError(
        'Frågan har redan tagits emot för sändning. Läs in samtalet igen för att se om svaret har kommit.',
      );
    }
    // From here what is heard is the other assistant's: the listener draws it as such from its first word.
    emit({ type: 'handed', assistant: { id: picked, name: listed.name, source: listed.source } });
    emit({ type: 'step', step: { ...step, status: 'running' } });
    const continued = mine?.session;
    const { body, cut, cites, session, link, failed } = await askAssistant(
      outside,
      persona,
      { id: picked, name: listed.name, source: listed.source },
      input.text,
      mine,
      (delta, reset) => emit(reset ? { type: 'text', delta, reset: true } : { type: 'text', delta }),
      { kind: 'handover' },
      observer.signal,
    );
    emit({ type: 'step', step: { ...step, status: failed ? 'error' : 'complete', ms: took() } });
    const at = clock().toISOString();
    const conversationId = existing?.id ?? ids();
    const connector = connectorOf(picked);
    const state: Handover = withHandover(existing?.handover, {
      assistant: picked,
      name: listed.name,
      source: listed.source,
      ...(session ? { session } : {}),
      ...(link ? { link } : {}),
    });
    const who = { assistant: picked, name: listed.name, source: listed.source };
    const asked = { ...who, ...(routed ? { routed: true as const } : {}), ...(side ? { side: true as const } : {}) };
    const answerMeta: MessageMeta = {
      shape: 'svar',
      assistant: 'handover',
      source: listed.name,
      // The answer is the source's: it stays readable only while the person still has that connector and its listing.
      access: {
        connectors: [connector],
        capabilities: [registry.connector(connector)?.assistants?.list].filter((n): n is string => !!n),
        authorizationVersion: persona.authorizationVersion,
      },
      handover: {
        ...who,
        ...(link ? { link } : {}),
        ...(cites.length ? { cites } : {}),
        ...(failed ? { failed: true as const } : {}),
        ...(cut ? { cut: true as const } : {}),
        ...(side ? { side: true as const } : {}),
      },
      // What the answer was written from: the connector whose assistant answered (D122 item 4).
      basis: { connectors: [connector] },
    };
    const write = () =>
      store.transaction(async tx => {
        if (!existing) {
          await tx.insertThread({
            id: conversationId,
            personId: persona.id,
            kind: 'question',
            topic: 'question',
            title: clippedTitle(input.text),
            state: 'open',
            week: null,
            connector: 'clew',
            area: 'fragor',
            summary: body || input.text.slice(0, 200),
            handover: state,
            items: [],
            actions: [],
            waitingOn: null,
            deadline: null,
            trigger: { reason: 'Du ställde en fråga', source: listed.name, at },
            createdAt: at,
            updatedAt: at,
          });
        } else {
          // What is said at the side does not become the conversation's summary: that stays the transcript's.
          await tx.updateThread(conversationId, { ...(side ? {} : { summary: body }), updatedAt: at, handover: state });
        }
        await tx.addMessage(conversationId, {
          role: 'user',
          body: input.text,
          at,
          meta: { handed: asked, ...(input.turn ? { turn: input.turn } : {}) },
        });
        await tx.addMessage(conversationId, { role: 'assistant', body, at, meta: answerMeta });
        await tx.writeAudit({
          actor: persona.principal.id,
          action: 'conversation.handed',
          subject: 'thread:' + conversationId,
          at,
          details: {
            assistant: picked,
            connector,
            session: continued ? 'continued' : 'new',
            // What the person chose to send with the question; nothing can be yet.
            chips: [],
            cites: cites.length,
            ms: took(),
            ...(cut ? { cut: true } : {}),
            ...(failed ? { failed } : {}),
            ...(side ? { side: true } : {}),
            // How the assistant was chosen: by the person in the list above the field, or on Clew's suggestion.
            ...(routed ? { routed: 'suggested' } : {}),
            // The question was held for naming a person or a card of the asker's, and they sent it anyway.
            ...(input.confirmed ? { confirmed: true } : {}),
          },
        });
      });
    try {
      await write();
    } catch (e) {
      // The question went to the other system and its turn could not be written: another send of it under the same
      // key wrote first (WD-L3), or the store did not answer. What was asked there is still on record, in a transaction
      // of its own, as a turn of Clew's own that is not written is (`conversation.failed`): which assistant, never a
      // word of the question or the answer.
      try {
        await store.transaction(tx =>
          tx.writeAudit({
            actor: persona.principal.id,
            action: 'conversation.failed',
            subject: existing ? 'thread:' + existing.id : 'person:' + persona.id,
            at,
            details: {
              assistant: picked,
              connector,
              session: continued ? 'continued' : 'new',
              chips: [],
              ms: took(),
              ...(side ? { side: true } : {}),
              failure: (e instanceof Error ? e.name : typeof e).slice(0, 40),
            },
          }),
        );
      } catch (failure) {
        deps.log(
          'assistant: the audit row of a handed turn that was not written was not written:',
          String(failure).slice(0, 200),
        );
      }
      throw e;
    }
    const conversation = (await access.read(persona, conversationId))!;
    return {
      conversationId,
      thread: conversation,
      shape: 'svar',
      assistant: 'handover',
      answer: { body, source: listed.name, at },
      clewActions: [],
      followUps: [],
    };
  };
}

/** What one question to another system's assistant came to (`askAssistant`). */
export interface AskedAnswer {
  /** The answer as Clew keeps it, at most `ASK_ANSWER_MAX` characters, or Clew's own words for a failure. */
  body: string;
  /** The answer was longer than Clew keeps. */
  cut: boolean;
  /** The sources it cites, each once, at most `ASK_SOURCES_MAX`; none when it failed. */
  cites: AssistantAskSource[];
  /** The source's key for the conversation it keeps, to continue in. */
  session?: string;
  /** Where the same conversation continues in the source's own interface. */
  link?: string;
  /** The kind of failure; `body` is then Clew's words for it. */
  failed?: CapabilityError['code'];
}
/**
 * One question to one assistant of another system, the person's text as they wrote it and nothing else, and its answer
 * gathered as Clew keeps it (D125 items 2, 7 and 8): the text up to `ASK_ANSWER_MAX` and marked cut beyond it, the
 * sources it cites up to `ASK_SOURCES_MAX` and each once, the session to continue in and the way on in its own system.
 * `kept` is what the conversation remembers of an earlier exchange with the same assistant, so a follow-up continues
 * the source's conversation. `heard` hears the text as it arrives, and once more with `reset` when a failure takes back
 * what was heard. A failure, an answer without a word and an assistant that declined without one are said in Clew's
 * own words by the kind of failure (`askRefusal`), never the source's. The person stopping the turn (`stop`) is
 * `TurnStopped`. A hand-over uses the source's own bounds (D125 item 2). A consult passes its own limit
 * (D177 item 9): the source is told to stop then, and an answer that has not ended by then is a failure, whether or not
 * the source heard. Used by the hand-over (`handoverPath`) and by a consult (`consult.ts`) alike.
 */
export async function askAssistant(
  outside: NonNullable<AssistantDeps['handover']>,
  persona: AuthenticatedContext,
  assistant: Pick<HandoverAssistant, 'id' | 'name' | 'source'>,
  question: string,
  kept: { session?: string; link?: string } | undefined,
  heard: (delta: string, reset?: boolean) => void,
  route: { kind: 'handover' } | { kind: 'consult'; limitMs: number },
  stop?: AbortSignal,
): Promise<AskedAnswer> {
  const limit = route.kind === 'consult' ? AbortSignal.timeout(route.limitMs) : undefined;
  const signal = limit ? AbortSignal.any([...(stop ? [stop] : []), limit]) : stop;
  const continued = kept?.session;
  let body = '';
  let cut = false;
  const cites: AssistantAskSource[] = [];
  let session = continued;
  let link = kept?.link;
  let failed: CapabilityError['code'] | undefined;
  // A source may still end its answer with `handback` (D125 item 12). Clew no longer acts on it (the product owner,
  // 2026-11-16): the answer stands as any other, and an assistant that declined without a word did not answer.
  let silent = false;
  try {
    const events = outside.ask(
      persona,
      assistant.id,
      { question, ...(continued ? { session: continued } : {}) },
      route.kind,
      signal,
    );
    for await (const event of limit ? within(events, limit, assistant.source) : events) {
      if (event.type === 'text') {
        const room = ASK_ANSWER_MAX - body.length;
        const delta = event.delta.slice(0, Math.max(0, room));
        if (delta.length < event.delta.length) cut = true;
        if (delta) {
          body += delta;
          heard(delta);
        }
      } else if (event.type === 'source') {
        if (
          cites.length < ASK_SOURCES_MAX &&
          !cites.some(c => c.label === event.source.label && c.link === event.source.link)
        )
          cites.push(event.source);
      } else if (event.type === 'done') {
        session = event.session;
        link = event.link ?? link;
      } else if (event.type === 'handback') {
        silent = event.reason === 'declined';
        session = event.session ?? session;
        link = event.link ?? link;
      }
    }
    // An answer without a word is no answer: the source failing, or an assistant that declined and wrote nothing.
    if (!body.trim()) throw new CapabilityError('no answer', 'unavailable');
  } catch (error) {
    if (stop?.aborted) throw new TurnStopped();
    if (!(error instanceof CapabilityError)) throw error;
    failed = error.code ?? 'unavailable';
    // Clew's own words by the kind of failure: a refusal the connector worded itself (a listing it refused, an ask it
    // failed with its own message) is never what the person reads or what Clew's model hears later.
    const silently = silent && !body.trim();
    body = silently
      ? `${assistant.name} svarade inte på frågan.`
      : askRefusal(failed === 'invalid' ? 'unknown' : failed, assistant.source);
    cut = false;
    cites.length = 0;
    heard(body, true);
  }
  if (stop?.aborted) throw new TurnStopped();
  return {
    body,
    cut,
    cites,
    ...(session ? { session } : {}),
    ...(link ? { link } : {}),
    ...(failed ? { failed } : {}),
  };
}
/**
 * The events of an answer until `limit` fires: then the answer is a failure (`unavailable`), whether the source heard
 * the signal or not, since a source in the process may never look at it. The iteration is closed either way.
 */
async function* within<T>(events: AsyncIterable<T>, limit: AbortSignal, source: string): AsyncGenerator<T> {
  const iterator = events[Symbol.asyncIterator]();
  const expired = new Promise<never>((_, reject) => {
    const fail = () => reject(new CapabilityError(askRefusal('unavailable', source), 'unavailable'));
    if (limit.aborted) fail();
    else limit.addEventListener('abort', fail, { once: true });
  });
  // Heard by the race below, or by nobody once the answer has ended in time.
  expired.catch(() => undefined);
  try {
    for (;;) {
      const next = await Promise.race([iterator.next(), expired]);
      if (next.done) return;
      yield next.value;
    }
  } finally {
    iterator.return?.()?.then(undefined, () => undefined);
  }
}
