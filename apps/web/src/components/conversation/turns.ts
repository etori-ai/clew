import { matchesWrittenTurn, turnRequestKey } from '@clew/contracts';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import type {
  Chip,
  ConsultedAnswer,
  ConversationInput,
  ConversationResponse,
  Handover,
  HandoverAssistant,
  MaterialRef,
  OpenThing,
  ThreadMessage,
  TurnEvent,
  TurnStep,
  Thread,
} from '@clew/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAnnounce, type ChatComposerInputHandle } from '@clew/ui';
import { api } from '../../api';
import { errorMessage } from '../../query-policy';
import { threadQuery } from '../../queries';
import { keys } from '../../query-keys';
import { applyThread } from '../../thread-cache';
import { useThreadAction } from '../../mutations';

/**
 * The turn machinery of a conversation (D31, D36), apart from where the conversation is drawn: the app's one
 * conversation (`ConversationProvider`, bound to the route) and the conversation beside a page (`usePageConversation`,
 * D141 rule 6) each hold one of these, so the box and the transcript are the same parts in both (D141, "One component").
 * Nothing here navigates.
 */
export type ClewAction = ConversationResponse['clewActions'][number];
export interface Conversation {
  id: string;
  title: string;
  messages: ThreadMessage[];
  /** The assistant of another system this conversation was handed to, if it was. */
  handover?: Handover;
  /** With `askedBeside`, what `refreshRefusal` reads of the conversation beside its messages (D181 item 6). */
  kind: Thread['kind'];
  askedBeside?: Thread['askedBeside'];
}
/** A refresh of an answer that did not go through, where the person pressed "Uppdatera svaret" (`Turns.refresh`). */
export interface RefreshFailed {
  answerId: string;
  /** The read under the answer whose "Ändrat sedan svaret" the button stands beside (`Ground` `key`). */
  read: string;
  message: string;
}
/** The assistant of another system the box is talking to: its key, its name and the system it lives in. */
export type Handed = Pick<HandoverAssistant, 'id' | 'name' | 'source'>;
export const conversationOf = (
  t: Pick<Thread, 'id' | 'title' | 'messages' | 'handover' | 'kind' | 'askedBeside'>,
): Conversation => ({
  kind: t.kind,
  ...(t.askedBeside ? { askedBeside: t.askedBeside } : {}),
  id: t.id,
  title: t.title,
  messages: t.messages,
  ...(t.handover ? { handover: t.handover } : {}),
});
/**
 * The turn on its way (D36): the question as sent, drawn at once under the earlier turns, the capabilities the answer
 * reads as they run, and the model's text so far. It gives way to the written turn when the answer is done.
 */
export interface PendingTurn {
  text: string;
  chips: Chip[];
  at: string;
  steps: TurnStep[];
  answer: string;
  /** The assistant of another system the question went to, when it did: the answer on its way is that assistant's. */
  handed?: Handed;
  /**
   * Clew's assistant suggests this assistant of another system for the question (D125 item 11). Nothing has been sent
   * there or saved: the question stays drawn with the choice under it until the person says yes or lets Clew answer.
   */
  offer?: HandoverAssistant;
  /**
   * With `offer`: the question was already on its way to that assistant and Clew held it, because it names someone the
   * person manages or one of their cards (D125 item 13). The choice is then to let Clew answer, or to send it anyway.
   */
  held?: 'person' | 'card';
  /**
   * With `handed`: the person said yes to Clew's suggestion of that assistant (D126 item 6). The question already on
   * the page is the one sent on: it says so, and the suggestion has become one line under it.
   */
  suggested?: true;
  /**
   * The assistants of other systems Clew's assistant consults in this turn, in the order asked (D177 item 9): each
   * answer as it is written, then as it is kept. Clew's own text (`answer`) comes under them.
   */
  consulted?: ConsultOnWay[];
  /** The files the person handed in with the question (D176 item 5), drawn over it as the written one will have them. */
  handedIn?: MaterialRef[];
}
/**
 * A consulted assistant's answer in the turn on its way: as it is written (`writing`), until the stream says how it is
 * kept, which is the `ConsultedAnswer` the written message carries (`MessageMeta.consulted`).
 */
export type ConsultOnWay = ConsultedAnswer & { writing?: true };
/** Whether a consulted answer is still being written: Clew's own answer waits under it without holding its place. */
export const consulting = (p: Pick<PendingTurn, 'consulted'>) => !!p.consulted?.some(c => c.writing);
/** The last consulted answer of that assistant still being written, if one is (one assistant may be asked twice). */
function writingOf(list: readonly ConsultOnWay[], assistant: string): number {
  for (let at = list.length - 1; at >= 0; at--) if (list[at]!.writing && list[at]!.assistant === assistant) return at;
  return -1;
}
/**
 * The turn on its way as one more event of its stream says it (D36): another system's assistant took the turn, a read
 * or a consultation started or ended, Clew's text grew or started over, a consulted answer grew or started over, or it
 * was kept as it will be written (D177 item 9). Pure, so every place that draws a turn on its way folds the same.
 */
export function onTurnEvent(p: PendingTurn, event: TurnEvent): PendingTurn {
  switch (event.type) {
    // The turn went to another system's assistant: what follows is drawn as that assistant's from its first word.
    case 'handed':
      return { ...p, handed: event.assistant, answer: '' };
    case 'step':
      return {
        ...p,
        steps: p.steps.some(s => s.id === event.step.id)
          ? p.steps.map(s => (s.id === event.step.id ? event.step : s))
          : [...p.steps, event.step],
      };
    case 'text':
      return { ...p, answer: event.reset ? event.delta : p.answer + event.delta };
    case 'consult': {
      const list = p.consulted ?? [];
      const at = writingOf(list, event.assistant.id);
      if (at < 0) {
        const { id, name, source } = event.assistant;
        return { ...p, consulted: [...list, { assistant: id, name, source, body: event.delta, writing: true }] };
      }
      const was = list[at]!;
      const body = event.reset ? event.delta : was.body + event.delta;
      return { ...p, consulted: list.map((c, i) => (i === at ? { ...was, body } : c)) };
    }
    case 'consulted': {
      // Kept as it is written: it replaces what was drawn for that assistant, or stands as the next one asked.
      const list = p.consulted ?? [];
      const at = writingOf(list, event.answer.assistant);
      return {
        ...p,
        consulted: at < 0 ? [...list, event.answer] : list.map((c, i) => (i === at ? event.answer : c)),
      };
    }
  }
}
/** What was done for the person, said under the transcript, with Ångra while it can be undone. */
export type Done = { text: string; undo?: () => Promise<void> } | null;
/** One question on its way: what was typed, what goes with it, the conversation it continues, and what the host hears. */
export interface Send {
  raw: string;
  text: string;
  chips: Chip[];
  /** The one of the chips that stands open beside the transcript; never with a question to another system's assistant. */
  beside?: string | undefined;
  /** The conversation the question continues; null starts a new one. */
  current: string | null;
  /** The assistant of another system the question goes to; absent, Clew's own answers. */
  handed?: Handed | undefined;
  /** The person said yes to Clew's suggestion of that assistant. */
  suggested?: boolean;
  /** The person chose to let Clew answer: the question is not offered to another assistant again. */
  own?: boolean;
  /** Clew held the question and the person chose to send it anyway. */
  confirmed?: boolean;
  /**
   * The page the question was asked beside (D141 rules 4 and 6): what it shows, as the subject's key and its words. A
   * conversation the question starts is kept as asked beside that subject, so the pane finds it again on any device
   * and the rail leaves it out until it is opened as a conversation; on a conversation that exists it says nothing.
   */
  page?: { subject: string; label: string } | undefined;
  /**
   * The thing that stands open where the question is asked (D136 item 1): a person, a unit or a record on its page
   * beside the pane, or beside the transcript on the conversation's page. Only which thing: the server resolves it as
   * the asker. Never with a question to another system's assistant.
   */
  thing?: OpenThing | undefined;
  /**
   * The working material handed in for this question (D176 item 5). Only its space and the new files' refs go
   * with the question. The files are drawn over it on its way. Never sent to another system's assistant.
   */
  material?: { space: string; items: MaterialRef[] } | undefined;
  /** Clew suggests another system's assistant for this question: the host hears it and asks the person. */
  onOffer?: (assistant: HandoverAssistant, held?: 'person' | 'card') => void;
  /** The question is drawn: the host puts the transcript where it belongs. */
  onStart?: () => void;
  /** The written turn has come back, before the cache is written. */
  onAnswered?: (response: ConversationResponse) => void;
  /** Whether the box takes the focus back when the turn has ended; it does unless the host says otherwise. */
  refocus?: () => boolean;
}
/**
 * The request one question goes as (`ConversationInput`): what stands open (`beside`), the page it was asked beside
 * (`page`) and the thing that stands open there (`thing`, D136 item 1) go with a question to Clew only; to another
 * system's assistant the words go with the chips the person chose and nothing of the page.
 */
export function turnInput({
  text,
  chips,
  beside,
  current,
  handed,
  suggested,
  own,
  confirmed,
  page,
  thing,
  material,
}: Omit<Send, 'raw'>): ConversationInput {
  return {
    text,
    chips,
    ...(beside && !handed ? { beside } : {}),
    ...(current ? { conversationId: current } : {}),
    ...(handed ? { assistant: handed.id } : {}),
    ...(handed && suggested ? { suggested: true as const } : {}),
    ...(own ? { own: true as const } : {}),
    ...(handed && confirmed ? { confirmed: true as const } : {}),
    ...(page && !handed ? { page } : {}),
    ...(thing && !handed ? { thing } : {}),
    ...(material?.items.length && !handed
      ? { material: material.space, materialRefs: material.items.map(item => item.ref) }
      : {}),
  };
}

/** The turn machinery a box and its transcript share: one conversation, its turn on its way, and what an answer offers. */
export interface Turns {
  conversation: Conversation | null;
  openId: string | null;
  setOpenId: Dispatch<SetStateAction<string | null>>;
  latest: ConversationResponse | null;
  setLatest: Dispatch<SetStateAction<ConversationResponse | null>>;
  pending: PendingTurn | null;
  done: Done;
  setDone: Dispatch<SetStateAction<Done>>;
  busy: boolean;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  value: string;
  setValue: Dispatch<SetStateAction<string>>;
  input: RefObject<ChatComposerInputHandle | null>;
  abortTurn(reason: 'stop' | 'leave'): void;
  /**
   * Lets go of everything at once: the turn on its way is left (nothing goes back in the box) and the conversation, the
   * answer, what was done, the error and the words in the box are cleared. The conversation beside a page does this
   * when the page shows another subject (D141 rule 6: one conversation per subject).
   */
  reset(): void;
  send(request: Send): Promise<void>;
  /**
   * "Uppdatera svaret" (D181): a new turn in this conversation, asked and answered under the server's rules, tied to the
   * answer it refreshes. `read` is the read the person pressed at, where a failure is said (`refreshFailed`). Nothing
   * but the person's press calls it.
   */
  refresh(answerId: string, read: string): Promise<void>;
  refreshFailed: RefreshFailed | null;
  performActions(actions: ClewAction[]): Promise<void>;
  cancelActions(): void;
  makeCard(messageId: string): Promise<void>;
}

/** A question's key (WD-L3): the server writes it on the question, so the same question sent again is not asked twice. */
const turnKey = () => crypto.randomUUID();
export interface Unanswered {
  requestKey: string;
  turn: string;
}
export const keyFor = (kept: Unanswered | null, request: ConversationInput): Unanswered => {
  const requestKey = turnRequestKey(request);
  return kept?.requestKey === requestKey ? kept : { requestKey, turn: turnKey() };
};
/** A broken response may still have committed. A different question under the key must not be shown or retried with it. */
export async function writtenUnder(turn: string, request: ConversationInput) {
  const written = await api.writtenTurn(turn).then(
    r => r.written,
    () => null,
  );
  if (!written) return null;
  const index = written.thread.messages.findIndex(m => m.role === 'user' && m.meta?.turn === turn);
  return (await matchesWrittenTurn(written.thread, index, request)) ? written : 'different';
}

/** What was written under a refresh's key (D181): its question carries the key and the answer it refreshed. */
export async function refreshedUnder(turn: string, answerId: string) {
  const written = await api.writtenTurn(turn).then(
    r => r.written,
    () => null,
  );
  return written?.thread.messages.some(m => m.role === 'user' && m.meta?.turn === turn && m.meta.refreshOf === answerId)
    ? written
    : null;
}

/**
 * One conversation's turns (D31, D36): the question is drawn at once with its answer pending under it, the box is
 * cleared and rests with Stoppa, and the answer streams in, the capabilities it reads as steps and the model's text as
 * it is written. The written turn replaces the pending one when it is done. A turn left behind (another conversation)
 * is stopped and nothing goes back.
 *
 * Stopped or failed, the turn may still have been written (WD-L3): a proposal the model made into an item before
 * Stoppa, or an answer committed before the connection broke. Every question carries a key the server writes on it, and
 * before the page says anything it asks for what was written under the key: a written turn is drawn as answered, and
 * otherwise the question goes back in the box with its key, so sending the same words again from the same place is
 * answered with what was written meanwhile, never asked twice.
 *
 * The conversation on the page is the query cache's (D33, WD-L6): its id is kept here and its thread read from the
 * cache, so a change notice (D46) draws a turn written in another tab or by another system's assistant. A turn runs as a
 * mutation of the cache, so a notice waits until its thread is written (`changeNotices`), and every thread an answer
 * carries goes into the cache, the same path as a card's own action.
 */
export function useTurns(onThreadChange: (thread: Thread) => void): Turns {
  const announce = useAnnounce();
  const client = useQueryClient();
  const { apply } = useThreadAction({ onChange: onThreadChange });
  const input = useRef<ChatComposerInputHandle>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = useQuery({ ...threadQuery(openId ?? ''), enabled: !!openId });
  const conversation = useMemo(
    () => (openId && opened.data?.id === openId ? conversationOf(opened.data) : null),
    [openId, opened.data],
  );
  const [latest, setLatest] = useState<ConversationResponse | null>(null);
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [done, setDone] = useState<Done>(null);
  // The turn in flight and why it would be aborted: Stoppa and closing put the question back in the box, leaving does not.
  const inflight = useRef<AbortController | null>(null);
  const abortReason = useRef<'stop' | 'leave'>('stop');
  const unanswered = useRef<Unanswered | null>(null);
  const [refreshFailed, setRefreshFailed] = useState<RefreshFailed | null>(null);
  // A refresh whose stream broke keeps its key for the next press on the same answer: the server may still have written it.
  const unrefreshed = useRef<{ answerId: string; turn: string } | null>(null);
  const { mutateAsync: tracked } = useMutation<void, unknown, () => Promise<void>>({ mutationFn: turn => turn() });
  const abortTurn = useCallback((reason: 'stop' | 'leave') => {
    // A suggestion waiting for the person's answer is not a turn in flight: leaving it behind just takes it away.
    setPending(p => (p?.offer ? null : p));
    if (!inflight.current) return;
    abortReason.current = reason;
    inflight.current.abort();
  }, []);
  const reset = useCallback(() => {
    abortTurn('leave');
    setPending(null);
    setOpenId(null);
    unanswered.current = null;
    unrefreshed.current = null;
    setRefreshFailed(null);
    setLatest(null);
    setDone(null);
    setError(null);
    setValue('');
  }, [abortTurn]);
  // Leaving the page stops the turn too: an answer must not pull the person back to a conversation they left.
  useEffect(() => () => inflight.current?.abort(), []);
  // The written turn: its thread goes into the cache before the pending turn gives way to it, so the transcript is
  // never without it, and the page that asked hears of it only while the person is still there.
  const landed = useCallback(
    async (
      response: ConversationResponse,
      left: () => boolean,
      onAnswered?: (response: ConversationResponse) => void,
    ) => {
      onThreadChange(response.thread);
      await applyThread(client, response.thread);
      // What the assistant carried out alone in the turn (D176 item 8) changed the person's own data or decided a work
      // item: the receipt under the answer reads them again, as does any other answer's that is on the page, and Min
      // AI's Aktivitet reads what the assistant did again.
      void client.invalidateQueries({ queryKey: keys.assistantOwn });
      void client.invalidateQueries({ queryKey: keys.assistantActivity });
      for (const act of response.thread.messages.at(-1)?.meta?.acts ?? [])
        if (act.kind === 'action') void client.invalidateQueries({ queryKey: keys.thread(act.thread) });
      if (left()) {
        setPending(null);
        return;
      }
      // The message list was on the page while the answer was written, so the log speaks it once it is done (4.1.3).
      setOpenId(response.thread.id);
      setLatest(response);
      setPending(null);
      onAnswered?.(response);
      // A draft's or a proposal's thread for its card; the verbs about a chip may have changed.
      if (response.draft) apply(response.draft.thread);
      else if (response.forslag)
        void client
          .query({ ...threadQuery(response.forslag.threadId), staleTime: 0 })
          .then(apply)
          .catch(() => undefined);
      void client.invalidateQueries({ queryKey: keys.verbsAll });
    },
    [apply, client, onThreadChange],
  );
  const send = useCallback(
    async (request: Send) => {
      const { raw, text, chips, current, handed, suggested, onOffer, onStart, onAnswered, refocus } = request;
      if (!text || busyRef.current) return;
      if (!current) {
        setOpenId(null);
        setLatest(null);
      }
      const question = turnInput(request);
      const kept = keyFor(unanswered.current, question);
      const { turn } = kept;
      unanswered.current = null;
      let offered = false;
      const controller = new AbortController();
      inflight.current = controller;
      abortReason.current = 'stop';
      busyRef.current = true;
      setBusy(true);
      setError(null);
      setRefreshFailed(null);
      setDone(null);
      setPending({
        text,
        chips,
        at: new Date().toISOString(),
        steps: [],
        answer: '',
        ...(handed ? { handed } : {}),
        ...(handed && suggested ? { suggested: true as const } : {}),
        ...(request.material?.items.length && !handed ? { handedIn: request.material.items } : {}),
      });
      setValue('');
      onStart?.();
      announce(handed ? `Frågar ${handed.name} …` : 'Söker svar …');
      const left = () => controller.signal.aborted && abortReason.current === 'leave';
      // Clew's assistant consulting another system's assistant without asking first (D177 item 9) is said as it starts,
      // once for each: the person's words are on their way there. The answer itself is spoken by the log, once.
      let asking: string | null = null;
      const land = (response: ConversationResponse) => landed(response, left, onAnswered);
      try {
        await tracked(async () => {
          try {
            const response = await api.converseStream(
              { ...question, turn },
              event => {
                if (event.type === 'consult' && asking !== event.assistant.id) {
                  asking = event.assistant.id;
                  announce(`Frågar ${event.assistant.name} i ${event.assistant.source} …`);
                } else if (event.type === 'consulted') asking = null;
                setPending(p => p && onTurnEvent(p, event));
              },
              controller.signal,
            );
            if ('offer' in response) {
              // Nothing was sent or saved: the question stays on the page with the choice under it, and the box rests.
              const { offer, held } = response;
              setPending(p => {
                if (!p) return p;
                const { handed: _sentTo, held: _before, consulted: _asked, ...rest } = p;
                return { ...rest, steps: [], answer: '', offer, ...(held ? { held } : {}) };
              });
              announce(
                held
                  ? `Frågan är inte skickad. Den ser ut att gälla ${held === 'person' ? 'din personal' : 'ett av dina ärenden'}. Välj i samtalet.`
                  : `${offer.name} i ${offer.source} kan svara på det här. Välj i samtalet.`,
              );
              offered = true;
              onOffer?.(offer, held);
              return;
            }
            await land(response);
          } catch (e) {
            const stopped = controller.signal.aborted;
            // A turn left behind is not read back: nothing pulls the person to a conversation they left.
            const written = left() ? null : await writtenUnder(turn, question);
            if (written && written !== 'different') {
              await land(written);
              if (stopped) announce('Svaret hann skrivas innan frågan stoppades. Det står i samtalet.');
              return;
            }
            setPending(null);
            if (left()) return;
            unanswered.current = written === 'different' ? null : kept;
            setValue(v => v || raw);
            if (!stopped) setError(errorMessage(e, 'Frågan kunde inte ställas.'));
            else announce('Frågan avbröts. Den ligger kvar i rutan.');
          }
        });
      } finally {
        if (inflight.current === controller) inflight.current = null;
        busyRef.current = false;
        setBusy(false);
        if (!offered && (refocus?.() ?? true)) input.current?.focus();
      }
    },
    [announce, landed, tracked],
  );
  const refresh = useCallback(
    async (answerId: string, read: string, holdsFocus?: () => boolean) => {
      if (!conversation || busyRef.current) return;
      const at = conversation.messages.findIndex(m => m.id === answerId);
      const question = conversation.messages[at - 1];
      if (!question) return;
      const turn = unrefreshed.current?.answerId === answerId ? unrefreshed.current.turn : turnKey();
      unrefreshed.current = null;
      const controller = new AbortController();
      inflight.current = controller;
      abortReason.current = 'stop';
      busyRef.current = true;
      setBusy(true);
      setError(null);
      setRefreshFailed(null);
      setDone(null);
      setPending({ text: question.body, chips: [], at: new Date().toISOString(), steps: [], answer: '' });
      announce('Uppdaterar svaret …');
      const left = () => controller.signal.aborted && abortReason.current === 'leave';
      // The button goes as the new answer lands: where it still holds the focus, the box takes it, as after a question.
      const land = async (response: ConversationResponse) => {
        const held = holdsFocus?.() ?? false;
        await landed(response, left);
        if (held && !left()) input.current?.focus();
      };
      try {
        await tracked(async () => {
          try {
            const response = await api.refreshStream(
              { conversationId: conversation.id, answerId, turn },
              event => setPending(p => p && onTurnEvent(p, event)),
              controller.signal,
            );
            await land(response);
          } catch (e) {
            const stopped = controller.signal.aborted;
            const written = left() ? null : await refreshedUnder(turn, answerId);
            if (written) {
              await land(written);
              if (stopped) announce('Svaret hann uppdateras innan det stoppades. Det nya svaret står i samtalet.');
              return;
            }
            // Nothing was written: the earlier answer stands as it did, and says at the read what happened.
            setPending(null);
            if (left()) return;
            unrefreshed.current = { answerId, turn };
            if (stopped) announce('Uppdateringen avbröts. Det tidigare svaret står kvar.');
            else setRefreshFailed({ answerId, read, message: errorMessage(e, 'Svaret kunde inte uppdateras.') });
          }
        });
      } finally {
        if (inflight.current === controller) inflight.current = null;
        busyRef.current = false;
        setBusy(false);
      }
    },
    [announce, conversation, landed, tracked],
  );
  const performActions = useCallback(
    async (actions: ClewAction[]) => {
      setBusy(true);
      setError(null);
      try {
        const threads: Thread[] = [];
        for (const a of actions)
          threads.push(a.kind === 'dismiss' ? await api.dismiss(a.threadId) : await api.snooze(a.threadId));
        threads.forEach(apply);
        setLatest(l => (l ? { ...l, clewActions: [] } : l));
        setDone({
          text:
            actions.length === 1
              ? `Klart. ${actions[0]!.kind === 'dismiss' ? 'Ärendet är avfärdat och ligger under Klart.' : 'Ärendet tas upp i morgon 06:00.'}`
              : 'Klart. Båda är gjorda.',
          undo: async () => {
            for (const a of actions) apply(await api.reopen(a.threadId));
            setDone({ text: 'Ångrat. Ärendet är tillbaka under Behöver dig.' });
          },
        });
      } catch (e) {
        setError(errorMessage(e, 'Något gick fel.'));
      } finally {
        setBusy(false);
        input.current?.focus();
      }
    },
    [apply],
  );
  const cancelActions = useCallback(() => setLatest(l => (l ? { ...l, clewActions: [] } : l)), []);
  const makeCard = useCallback(
    async (messageId: string) => {
      if (!conversation) return;
      setBusy(true);
      setError(null);
      try {
        const { output } = await api.runCapability('clew.cardFromAnswer', {
          conversationId: conversation.id,
          messageId,
        });
        const thread = await api.thread((output as { threadId: string }).threadId);
        apply(thread);
        setDone({
          text: `Klart. Ärendet "${thread.title}" ligger under Behöver dig. Knappen i ärendet öppnar källan.`,
        });
      } catch (e) {
        setError(errorMessage(e, 'Ärendet kunde inte skapas.'));
      } finally {
        setBusy(false);
        input.current?.focus();
      }
    },
    [conversation, apply],
  );
  return {
    conversation,
    openId,
    setOpenId,
    latest,
    setLatest,
    pending,
    done,
    setDone,
    busy,
    // A conversation that can no longer be read (gone, or no longer the person's to see) says so, as opening it did.
    error:
      error ??
      (openId && opened.isError && !opened.data ? errorMessage(opened.error, 'Samtalet kunde inte öppnas.') : null),
    setError,
    value,
    setValue,
    input,
    abortTurn,
    reset,
    send,
    refresh,
    refreshFailed,
    performActions,
    cancelActions,
    makeCard,
  };
}
