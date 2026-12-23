import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { notifyManager, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { answersWithRows, sameSubject, stockholmDate, type AskValues } from '@clew/contracts';
import type {
  HandoverAssistant,
  CalendarEvent,
  Draft,
  MaterialRef,
  MessageMeta,
  Prepared,
  RecordDraft,
  SourceCitation,
  Thread,
  ThreadMessage,
  TurnStep,
  View,
  ViewNoun,
  ViewRef,
} from '@clew/contracts';
import {
  AreaChip,
  AreaGlyph,
  ArrowsPointingOutIcon,
  Avatar,
  Badge,
  Button,
  Card,
  Collapsible,
  DocumentTextIcon,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatMessageMetadata,
  ChatSystemMessage,
  ChatToolCalls,
  EventList,
  HStack,
  Icon,
  Link,
  List,
  ListItem,
  UntrustedMarkdown,
  MetadataList,
  MetadataListItem,
  Skeleton,
  SparklesIcon,
  Text,
  Timestamp,
  Token,
  VisuallyHidden,
  VStack,
  agendaItems,
  useAnimatedLayout,
  useEntryAnimation,
  useStreamingText,
  type AnimatedLayout,
  type ChatToolCallItem,
  useMediaQuery,
  useAnnounce,
} from '@clew/ui';
import { mobileQuery } from '../../media';
import { dayLabel, displayDate, timeRange, weekNumber } from '@clew/calendar/dates';
import { areasQuery, calendarWeekQuery, entityDetailQuery, threadQuery, viewQuery } from '../../queries';
import { keys } from '../../query-keys';
import { DeclaredView, heldNow } from '../views/view';
import { useConversation, type ChipRef, type PendingTurn } from './conversation-context';
import { consulting, type ConsultOnWay } from './turns';
import { countedOrNone, reviewLabel, staleLabel } from '../views/panel-labels';
import {
  alsoNamed,
  answeredRows,
  changedSince,
  connectedRead,
  drawsUnderlag,
  groundsOf,
  pageHoldsMore,
  refreshable,
  type Changed,
  type OtherRead,
} from '../../start-answer';
import { useMarks, useObjectMark } from '../../marks';
import { FigureLines } from './figure-line';
import { ActionDialog } from '../work/action-dialog';
import { api, ApiError } from '../../api';
import { useDecisionSend } from '../../mutations';
import { filledIn, type ActionStep } from '../../action-path';
import { sameDraft } from '../../record-actions';
import {
  DraftCard,
  Drafted,
  PreparedTool,
  REPLACED,
  RecordDraftCard,
  type Concerned,
  type DraftState,
} from './drafted';
import { entityHref } from '../../person-address';
import { useSubjectNames } from '../../subject-names';
import { preparedToolOf } from '../../tool-prefill';
import { executionStatus } from '../../execution-status';
import {
  answerCard,
  figureBelongs,
  rowsSummary,
  systemSaidBy,
  type AnswerCard,
  type ViewRows,
} from '../../answer-card';
import { consultedWords, isSide, sentWords, shownLatest, sideCount, suggestedWords } from '../../conversation-about';
import { DOT } from '../../dot';
import {
  CHART_GONE,
  MATERIAL_STEPS,
  chartTableGone,
  keptWords,
  materialNames,
  materialStepWords,
} from '../../working-material';
import { itemPageHref, openItemId, rowFacts, rowLine } from '../../work-items';
import { isWebAddress } from '../../web-address';
import { withEntry } from '../../panel-address';
import { AnswerActs } from './acts';
import { OWN_STEPS } from './acts-state';
import { actedItems } from '../../receipt-state';

/** An action the assistant filled in (D112 item 8), as the transcript keeps it. */
export type ActionDraftRef = Draft & { kind: 'action'; actionId: string };
const isActionDraft = (draft: Draft | undefined): draft is ActionDraftRef =>
  draft?.kind === 'action' && !!draft.actionId;

/**
 * The assistant's draft of a work item's action (D112 item 8, boards Assistant and Calendar). On the conversation's
 * page: the action's name, an "Utkast" badge, the filled-in values as a short list, and two buttons; "Granska och
 * <verb>" opens the action's own dialog at its last step with these values, "Ändra" at its first (`DraftCard`). Beside
 * a page (`compact`, D138 item 8): the row "Ifyllt åt dig" with "Granska och skicka", which opens it at its last step
 * (`Drafted`). Either way it is the dialog the action's button opens (D112 item 10), on the work item, which sends
 * through the human decision. Nothing is sent from here. The draft reads the work item from the same cache as every
 * screen (D33), so once the person has sent it the draft says what came back, and a newer draft of the same action
 * marks this one as replaced.
 */
function ActionDraftCard({
  draft,
  at,
  replaced,
  compact,
}: {
  draft: ActionDraftRef;
  at: string;
  replaced: boolean;
  compact: boolean;
}) {
  const item = useQuery(threadQuery(draft.threadId));
  const thread = item.data;
  const action = thread?.actions.find(a => a.id === draft.actionId);
  // The draft opens the action's dialog itself (the product owner, 2026-11-16): the work item is not put beside the
  // transcript for it, where its head, facts and buttons said nothing the draft does not. The dialog and the decision
  // it sends are the same as on the item (`ActionDialog`, `useDecisionSend`); what the person changes in the dialog
  // is kept while the conversation is open.
  // `shown` is the item's version the decision is on (AM-4), as in the item's own dialog (`card.tsx`): the one it had
  // when the dialog opened, and after a refusal the one the dialog draws now.
  const [dialog, setDialog] = useState<{ open: boolean; startAt: ActionStep; shown: Thread } | null>(null);
  const shownNow = useRef(item.data);
  shownNow.current = item.data;
  const [typed, setTyped] = useState<AskValues | null>(null);
  const decision = useDecisionSend();
  // Whom the item's rows name, as the item's own "Berör" says them: read before the item is, so the hooks keep their order.
  const named = (thread?.items ?? []).filter(
    (i, n, all) => i.subject && all.findIndex(j => j.subject && sameSubject(j.subject, i.subject!)) === n,
  );
  const { nameOf } = useSubjectNames(named.map(i => i.subject!));
  if (!thread || !action) return null;
  const here = window.location.pathname + window.location.search;
  const concerns: Concerned[] = named.flatMap(i => {
    const name = nameOf(i.subject!);
    return name ? [{ name, href: entityHref(i.subject!, here) }] : [];
  });
  const asks = action.path?.asks ?? [];
  const values = typed ?? draft.values ?? {};
  // What the person did after the draft was written: the receipt read back, a decision on its way, or the item gone.
  const after = (instant: string | null | undefined) => !!instant && Date.parse(instant) >= Date.parse(at);
  const receipt = thread.receipt && after(thread.receipt.at) ? thread.receipt : null;
  const waiting = !receipt && after(thread.updatedAt) ? executionStatus(thread.execution) : null;
  const state: DraftState | null = receipt
    ? { variant: 'success', label: 'Skickat' }
    : waiting
      ? { variant: 'warning', label: 'Skickat, väntar på källan' }
      : replaced
        ? REPLACED
        : thread.state !== 'open'
          ? { variant: 'neutral', label: 'Ärendet är redan hanterat' }
          : null;
  // A draft a newer one replaced keeps its line and drops its values (the product owner, 2026-11-16): the values that
  // count are in the newest draft, and the older ones were read as a second form.
  const superseded = !receipt && !waiting && replaced;
  const filled = superseded ? [] : filledIn(asks, values);
  const detail = receipt?.headline ?? waiting;
  const open = (startAt: ActionStep) => setDialog({ open: true, startAt, shown: thread });
  const send = async (sent: AskValues): Promise<string | null> => {
    const shown = dialog?.shown ?? thread;
    const result = await decision.send(async () => {
      const answer = await api.act(shown, action.id, undefined, undefined, sent);
      if (answer.kind !== 'execute') throw new ApiError(500, 'Oväntat svar.');
      setDialog(d => (d ? { ...d, open: false } : d));
      return answer.thread;
    });
    if (result && 'error' in result) {
      setDialog(d => (d ? { ...d, shown: shownNow.current ?? d.shown } : d));
      return result.error;
    }
    return null;
  };
  const actionDialog = dialog && (
    <ActionDialog
      target={{ kind: 'item', thread, action }}
      isOpen={dialog.open}
      onOpenChange={isOpen => {
        if (!isOpen) setDialog(d => (d ? { ...d, open: false } : d));
      }}
      startAt={dialog.startAt}
      values={values}
      onValuesChange={update => setTyped(current => update(current ?? draft.values ?? {}))}
      onSend={send}
    />
  );
  if (compact)
    return (
      <>
        <Drafted
          title={action.label}
          concerns={concerns}
          filled={filled}
          state={state}
          detail={detail}
          onReview={() => open('effect')}
        />
        {actionDialog}
      </>
    );
  return (
    <DraftCard
      about={{
        source: thread.trigger.source,
        name: thread.title,
        href: itemPageHref(thread.id, here),
      }}
      title={action.label}
      concerns={concerns}
      filled={filled}
      state={state}
      detail={detail}
      onReview={() => open('effect')}
      onChange={() => open('fill-in')}
    >
      {actionDialog}
    </DraftCard>
  );
}

/**
 * Another assistant's answer with its lines kept: it is drawn as Markdown, where a single line break joins two lines,
 * and an assistant that was not written for Clew puts one thing per line. Each such break becomes a hard one; blank
 * lines, which already part paragraphs, are left.
 */
export const keepLines = (body: string) => body.replace(/([^\n])\n(?=[^\n])/g, '$1  \n');
/** The other system's assistant that wrote an answer, or undefined: Clew's own answers, and Clew's words about one that failed. */
const answeredBy = (m: ThreadMessage) => (m.meta?.handover && !m.meta.handover.failed ? m.meta.handover : undefined);
/** Whom a question went to: another system's assistant, or null for Clew. */
const askedOf = (m: ThreadMessage) => (m.meta?.handed && !m.meta.handed.declined ? m.meta.handed : null);
const lastQuestion = (messages: ThreadMessage[]) => [...messages].reverse().find(x => x.role === 'user');
/** A line in the transcript where whom the person talks to changes: its words, and the system it turns to, if any. */
interface TurnLineContent {
  text: string;
  /** The other system the conversation turns to: its connector, for the colour of its mark, and its word. Absent for Clew. */
  system?: { connector: string; source: string };
}
const connectorOf = (assistant: string) => assistant.slice(0, assistant.indexOf(':'));
const toAssistant = (to: { assistant: string; name: string; source: string }): TurnLineContent => ({
  text: `Du pratar med ${to.name}`,
  system: { connector: connectorOf(to.assistant), source: to.source },
});
const toClew = (text: string): TurnLineContent => ({ text });
/**
 * The line drawn above a question where the recipient changed: the first question to another assistant, a question to
 * Clew after one, or to another assistant after Clew. Nothing where the conversation went on with the same one, and
 * nothing above a conversation that starts with Clew.
 */
function switchLine(messages: ThreadMessage[], i: number): TurnLineContent | undefined {
  const m = messages[i]!;
  if (m.role !== 'user') return undefined;
  const before = lastQuestion(messages.slice(0, i));
  const to = askedOf(m);
  const from = before ? recipientAfter(messages.slice(0, i)) : null;
  if ((to?.assistant ?? null) === (from?.assistant ?? null)) return undefined;
  // The box under the transcript is Clew's, always: a question to Clew needs no line saying so.
  return to ? toAssistant(to) : undefined;
}
/**
 * Whom the conversation was with once its turns so far had ended: the assistant of the last question, unless that
 * assistant handed the question back or answered and returned the conversation (D125 item 12), which has its own line.
 */
function recipientAfter(messages: ThreadMessage[]) {
  const question = lastQuestion(messages);
  const answer = [...messages].reverse().find(x => x.role === 'assistant');
  if (!question || answer?.meta?.handedBack || answer?.meta?.handover?.returned) return null;
  return askedOf(question);
}
/**
 * The words above Clew's own answer to a question another assistant handed back, in a conversation from before
 * 2026-11-16: an assistant no longer hands a question back, and Clew no longer answers in its place unasked.
 */
const handedBackText = (name: string) => `${name} lämnade tillbaka frågan · assistenten svarar`;
function handedBackLine(m: ThreadMessage): TurnLineContent | undefined {
  return m.role === 'assistant' && m.meta?.handedBack ? toClew(handedBackText(m.meta.handedBack.name)) : undefined;
}
/** The same line for the question on its way. */
function pendingSwitch(
  messages: ThreadMessage[],
  pending: { handed?: { id: string; name: string; source: string } },
): TurnLineContent | undefined {
  const from = recipientAfter(messages);
  const to = pending.handed ?? null;
  if ((to?.id ?? null) === (from?.assistant ?? null)) return undefined;
  return to ? toAssistant({ assistant: to.id, name: to.name, source: to.source }) : undefined;
}
/**
 * A line in the transcript where whom the person talks to changes (D125 items 5 and 12): Astryx's system message, with
 * the words in the interface's strong weight and, before them, the mark of who answers from here on: the other system's, in
 * its own colour and with its word, or Clew's own. It enters on Astryx's entry motion when it appears in a conversation
 * already on the page, so a change that takes a moment (an assistant handing a question back) is seen as it happens;
 * nothing moves when the conversation is opened with the line already in it, or under reduced motion.
 */
function TurnLine({ line }: { line: TurnLineContent }) {
  const marks = useMarks();
  const entry = useEntryAnimation('slideDown');
  // The status row, not the ruled divider: its content wraps, which a mark and a sentence need at 320 px (1.4.10).
  return (
    <ChatSystemMessage xstyle={entry ?? undefined}>
      <HStack gap={2} vAlign="center" hAlign="center" wrap="wrap">
        {line.system ? (
          <AreaChip ordinal={marks.system(line.system.connector)?.ordinal ?? null} label={line.system.source} />
        ) : (
          <Icon icon={SparklesIcon} size="sm" color="accent" />
        )}
        <Text weight="semibold" color="primary">
          {line.text}
        </Text>
      </HStack>
    </ChatSystemMessage>
  );
}
/** The mark of another system's assistant beside what it wrote (board SamtalEneo): its initials on a square tile, as a person's are on a round one. */
export function AssistantMark({ name }: { name: string }) {
  return <Avatar name={name} size="sm" shape="square" tooltip={false} />;
}
/**
 * Where Clew suggested another system's assistant and the person chose it (D126 item 6, board SamtalEneo): the
 * suggestion has become this one line under the question, which stands once and says it was sent on. Ruled as the
 * board draws it where the line fits; on a phone the plain system message, whose words wrap (1.4.10), since the ruled
 * one keeps them on one line.
 */
function SuggestedLine({ name, source }: { name: string; source: string }) {
  const mobile = useMediaQuery(mobileQuery);
  return (
    <ChatSystemMessage variant={mobile ? 'default' : 'divider'}>{suggestedWords({ name, source })}</ChatSystemMessage>
  );
}
/**
 * Above what another system's assistant wrote: its name, and the mark of the system it lives in, in that system's own
 * colour (D71) with the system's word on it, so the colour never stands alone. With the surface under it and the
 * assistant's initials beside it, that says whose answer this is without saying whose it is not.
 */
function AssistantName({ assistant, name, source }: { assistant: string; name: string; source: string }) {
  const marks = useMarks();
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Text weight="semibold">{name}</Text>
      <AreaChip ordinal={marks.system(assistant.slice(0, assistant.indexOf(':')))?.ordinal ?? null} label={source} />
    </HStack>
  );
}
/**
 * Clew's suggestion to hand the question to another system's assistant, and the person's two answers to it (board
 * SamtalEneoFraga). The first button takes the focus when it appears, since the turn waits for this choice; either
 * button sends the question as it was written, to that assistant or to Clew. Yes does not write the question again: the
 * one on the page is marked as sent on, and this suggestion becomes one line under it (D126 item 6).
 */
function HandoverOffer({
  offer,
  held,
  isDisabled,
}: {
  offer: HandoverAssistant;
  held?: 'person' | 'card' | undefined;
  isDisabled: boolean;
}) {
  const talk = useConversation();
  const first = useRef<HTMLButtonElement>(null);
  // The offer comes while its turn is still ending, with its buttons disabled: the first one takes the focus once it
  // can, one time for each offer.
  const taken = useRef<string | null>(null);
  const key = `${offer.id}:${held ?? ''}`;
  useEffect(() => {
    if (isDisabled || taken.current === key) return;
    taken.current = key;
    first.current?.focus();
  }, [key, isDisabled]);
  // A question Clew held on its way out (D125 item 13): the safe answer comes first and takes the focus.
  if (held)
    return (
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge variant="warning" icon={<Icon icon="warning" size="sm" />} label="Inte skickad" />
          <Text>
            {`Frågan ser ut att gälla ${held === 'person' ? 'din personal' : 'ett av dina ärenden'}. Skickar du den till `}
            <Text as="span" weight="semibold">
              {offer.name}
            </Text>
            {` hamnar den i ${offer.source}.`}
          </Text>
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Button
            ref={first}
            size="sm"
            variant="primary"
            label="Låt assistenten svara"
            isDisabled={isDisabled}
            onClick={talk.declineOffer}
          />
          <Button
            size="sm"
            label={`Skicka till ${offer.name} ändå`}
            isDisabled={isDisabled}
            onClick={talk.acceptOffer}
          />
        </HStack>
      </VStack>
    );
  return (
    <VStack gap={3}>
      <Text>
        <Text as="span" weight="semibold">
          {offer.name}
        </Text>
        {` i ${offer.source} kan svara på det här. Vill du att jag skickar frågan dit? Bara din fråga skickas, inget annat ur samtalet.`}
      </Text>
      {offer.description && <Text type="supporting">{offer.description}</Text>}
      <HStack gap={2} wrap="wrap">
        <Button
          ref={first}
          variant="primary"
          label={`Skicka till ${offer.name}`}
          isDisabled={isDisabled}
          onClick={talk.acceptOffer}
        />
        <Button variant="secondary" label="Svara själv" isDisabled={isDisabled} onClick={talk.declineOffer} />
      </HStack>
    </VStack>
  );
}
/**
 * What another system's assistant wrote, on a surface of its own (D125 item 6, board SamtalEneo): its answer unchanged,
 * the sources it cites as that system named them, each a link when it has an address, that the answer was longer than
 * Clew keeps when it was, and the way to the same conversation in the system itself, where it continues with everything
 * that assistant can do. Everything on the surface is that assistant's; Clew offers nothing of its own under it.
 */
export function AssistantAnswer({
  handover,
  isHeld,
  children,
}: {
  handover: HandoverMeta;
  /** Nothing of the answer is written yet: the surface takes a width of its own, since the placeholder's is a share of it. */
  isHeld?: boolean;
  children: ReactNode;
}) {
  const cites = handover.cites ?? [];
  return (
    <Card variant="muted" padding={4} {...(isHeld ? { width: '100%', maxWidth: 360 } : {})}>
      <VStack gap={3}>
        {children}
        {cites.length > 0 && (
          <MetadataList orientation="horizontal" title={<VisuallyHidden>Om källorna</VisuallyHidden>}>
            <MetadataListItem label={cites.length === 1 ? 'Källa' : 'Källor'}>
              <HStack gap={2} wrap="wrap">
                {cites.map((c, i) =>
                  c.link && isWebAddress(c.link) ? (
                    <Link key={i} href={c.link} target="_blank" rel="noreferrer">
                      {c.label}
                    </Link>
                  ) : (
                    <Text key={i} type="supporting">
                      {c.label}
                    </Text>
                  ),
                )}
              </HStack>
            </MetadataListItem>
          </MetadataList>
        )}
        {handover.cut && <Text type="supporting">Svaret var längre än det som visas här.</Text>}
        {handover.link && isWebAddress(handover.link) && (
          <Link href={handover.link} target="_blank" rel="noreferrer">
            {`Fortsätt samtalet i ${handover.source}`}
          </Link>
        )}
      </VStack>
    </Card>
  );
}
type HandoverMeta = Pick<NonNullable<MessageMeta['handover']>, 'source' | 'cites' | 'cut' | 'link'>;
/**
 * Over Clew's words about another system's assistant that did not answer, in the place of that assistant's name: the
 * words are Clew's, never an answer in the assistant's name (D125 item 6).
 */
function NotAnswered({ name }: { name: string }) {
  return (
    <HStack gap={1} vAlign="center">
      <Icon icon="warning" size="sm" color="warning" />
      <Text type="supporting">{`Clew · ${name} svarade inte`}</Text>
    </HStack>
  );
}
/**
 * The way on with another system's assistant under its answer (D128 item 3): its exchange beside the transcript, on the
 * conversation's page only, with how many questions were asked of it there.
 */
export interface AsideWay {
  href: (assistant: string) => string;
  /** The assistant whose exchange stands beside the transcript now. */
  open: string | null | undefined;
  /** How many questions were asked of an assistant in its panel. */
  asked: (assistant: string) => number;
}
/**
 * Another system's assistant's answer as its own message (D125 item 6, board SamtalEneo): its mark beside it, its name
 * and its system's over it, its answer on its surface (`AssistantAnswer`) and, on the conversation's page, the way on
 * with it (`AsideWay`). A handed answer and a consulted one (D177 item 9) are drawn alike. In the assistant's own panel
 * (`aside`) the panel's heading names it, so its name is unseen and the answer has no link of its own. On its way
 * (`onWay`) the text is revealed as it is written and the time is not said yet.
 */
function OtherAnswer({
  answer,
  at,
  onWay = false,
  aside = false,
  headingStart,
  way,
}: {
  answer: { assistant: string; name: string; source: string; body: string } & HandoverMeta;
  at?: string | undefined;
  onWay?: boolean;
  aside?: boolean;
  headingStart: 2 | 3;
  way?: AsideWay | undefined;
}) {
  const asked = way?.asked(answer.assistant) ?? 0;
  return (
    <ChatMessage
      sender="assistant"
      avatar={aside ? undefined : <AssistantMark name={answer.name} />}
      name={
        aside ? (
          <VisuallyHidden>{answer.name}</VisuallyHidden>
        ) : (
          <AssistantName assistant={answer.assistant} name={answer.name} source={answer.source} />
        )
      }
      metadata={
        at ? <ChatMessageMetadata timestamp={<Timestamp value={at} format="time" hasTooltip={false} />} /> : undefined
      }
    >
      <AssistantAnswer handover={aside ? { ...answer, link: undefined } : answer} isHeld={onWay && !answer.body}>
        {!onWay ? (
          <UntrustedMarkdown headingLevelStart={headingStart}>{keepLines(answer.body)}</UntrustedMarkdown>
        ) : answer.body ? (
          <StreamingAnswer text={keepLines(answer.body)} headingLevelStart={headingStart} />
        ) : (
          <HeldAnswer />
        )}
      </AssistantAnswer>
      {way && !onWay && (
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button
            size="sm"
            variant="secondary"
            label={`Fortsätt med ${answer.name}`}
            isDisabled={way.open === answer.assistant}
            href={way.href(answer.assistant)}
          />
          {asked > 0 && (
            <Text type="supporting">{asked === 1 ? '1 fråga i sidofältet' : `${asked} frågor i sidofältet`}</Text>
          )}
        </HStack>
      )}
    </ChatMessage>
  );
}
/**
 * The answers of other systems' assistants that Clew's assistant consulted in its turn without asking first (D177 item
 * 9; D176 item 3), in the order asked, above Clew's own words. Each is that assistant's own message, drawn as a handed
 * answer is (`OtherAnswer`): unchanged, with its sources and the way on to its panel. Over it one line says that Clew's
 * assistant put the person's question to it, so the transcript never reads as the person having sent it there. One
 * that did not answer is Clew's words under Clew's line for that, as a handed question's is, with no line over it:
 * whether the question reached that system at all is not known.
 *
 * On its way (`onWay`) an answer grows in place as it is written and settles as it is kept, and the rows stand where the
 * written ones will, so the log speaks each answer once (D36, 4.1.3). The transcript, the pane beside a page and the
 * answer under Hem's line draw these the same; only the conversation's page has the way on (`way`).
 */
export function ConsultedAnswers({
  consulted,
  onWay = false,
  at,
  headingStart,
  way,
}: {
  consulted: readonly ConsultOnWay[];
  onWay?: boolean;
  /** When the turn was written; absent on its way. */
  at?: string | undefined;
  headingStart: 2 | 3;
  way?: AsideWay | undefined;
}) {
  return (
    <>
      {consulted.flatMap((c, k) =>
        c.failed
          ? [
              <ChatMessage key={`answer-${k}`} sender="assistant" name={<NotAnswered name={c.name} />}>
                <ChatMessageBubble
                  variant="ghost"
                  width="100%"
                  metadata={
                    at ? (
                      <ChatMessageMetadata timestamp={<Timestamp value={at} format="time" hasTooltip={false} />} />
                    ) : undefined
                  }
                >
                  <UntrustedMarkdown headingLevelStart={headingStart}>{c.body}</UntrustedMarkdown>
                </ChatMessageBubble>
              </ChatMessage>,
            ]
          : [
              <ChatSystemMessage key={`line-${k}`}>{consultedWords(c)}</ChatSystemMessage>,
              <OtherAnswer
                key={`answer-${k}`}
                // While it is written nothing but its words is known; its sources and the way on come as it is kept.
                answer={c.writing ? { assistant: c.assistant, name: c.name, source: c.source, body: c.body } : c}
                at={at}
                onWay={onWay}
                headingStart={headingStart}
                way={way}
              />,
            ],
      )}
    </>
  );
}
/**
 * Whether Clew's assistant added nothing of its own under the answers it consulted (D177 item 9): no words and nothing
 * else an answer of its draws. Then no empty bubble is drawn, and no message of Clew's at all where it read nothing.
 */
export const addsNothing = (m: ThreadMessage): boolean =>
  !!m.meta?.consulted?.length &&
  !m.body.trim() &&
  !m.meta.prepared &&
  !m.meta.toolStart &&
  !m.meta.draft &&
  !m.meta.recordDraft &&
  !m.meta.sources?.length &&
  !m.meta.cards?.length &&
  !m.meta.acts?.length &&
  !m.meta.view;
/** Whether a message of Clew's is drawn for a written turn: not one that consulted, added nothing and read nothing. */
export const drawsOwn = (m: ThreadMessage): boolean => !addsNothing(m) || !!m.meta?.reads?.length;

/** The sources an answer cites (D26): `[n]` in the body becomes a numbered citation that opens the document; the first source's owner and review date are named under the answer, in supporting (artboard 7). */
function Sources({ sources }: { sources: SourceCitation[] }) {
  const first = sources[0]!;
  const stale = sources.find(s => s.stale);
  return (
    <MetadataList orientation="horizontal" title={<VisuallyHidden>Om källan</VisuallyHidden>}>
      <MetadataListItem label="Källa">
        <Text type="supporting">
          {sources.length === 1 ? first.label : `${first.label} och ${sources.length - 1} till`}
        </Text>
      </MetadataListItem>
      {first.owner && (
        <MetadataListItem label="Ägare">
          <Text type="supporting">{first.owner}</Text>
        </MetadataListItem>
      )}
      {first.reviewedAt && (
        <MetadataListItem label="Granskad">
          <Text type="supporting">{reviewLabel(first.reviewedAt).replace(/^granskad /, '')}</Text>
        </MetadataListItem>
      )}
      {stale && (
        <MetadataListItem label="Obs">
          <Text type="supporting">
            {stale.reviewedAt ? `Granskad för ${staleLabel(true, stale.reviewedAt)}` : staleLabel(true, undefined)}
          </Text>
        </MetadataListItem>
      )}
    </MetadataList>
  );
}
/** Under an answer: where it came from and, when a model wrote it, which one (D24), so a changed model is visible. A cited answer names its source in `Sources`, once. */
const answerFooter = (meta: MessageMeta | undefined) =>
  (meta?.model ? `Svar från ${meta.model.title}` : undefined) || undefined;
export const citationSources = (sources: SourceCitation[]) =>
  Object.fromEntries(
    sources.map(s => [String(s.n), { title: s.label, ...(s.link && isWebAddress(s.link) ? { url: s.link } : {}) }]),
  );

const EMPTY_EVENTS: CalendarEvent[] = [];
/** How long a read took, as H1 writes it: "0,8 s"; a read faster than a tenth is "< 0,1 s", never "0 s". */
const seconds = (ms: number) =>
  ms < 100 ? '< 0,1 s' : `${(ms / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} s`;
/** The step a handed-over turn shows (`HANDOVER_STEP` on the server): no capability of that name exists. */
const HANDOVER_STEP = 'clew.handover';
/**
 * A step whose title is already its whole sentence, as the server words it for each status: a question handed to
 * another system's assistant ("Frågar …"), what the turn did with its working material ("Tittar på …", D176 item 5)
 * and what the assistant did in its own data ("Sätter en påminnelse", D176 item 8).
 */
const saysItself = (capability: string) =>
  capability === HANDOVER_STEP || MATERIAL_STEPS.has(capability) || OWN_STEPS.has(capability);
/**
 * What a call did, in words (board SamtalVerktyg): a read is "Läser …" while it runs and "Läste …" once it has
 * answered; one that failed says so. A step that says itself (`saysItself`) is its title alone.
 */
const callWords = (title: string, status: TurnStep['status'], own = false) =>
  own
    ? title
    : status === 'running'
      ? `Läser ${title}`
      : status === 'error'
        ? `Kunde inte läsa ${title}`
        : `Läste ${title}`;
/**
 * A capability the pending answer reads (D36, D126 item 5): what it does as the call's name, the system it goes to as
 * its target, its own status as the stream says it (running, done, failed), and the time once it has answered. The
 * stream says a call when it starts, so there is no waiting status to show for a call not started yet.
 */
const stepCall = (s: TurnStep): ChatToolCallItem => ({
  key: s.id,
  name: callWords(s.title, s.status, saysItself(s.capability)),
  target: s.source,
  status: s.status,
  ...(s.ms !== undefined && s.status !== 'running' ? { duration: seconds(s.ms) } : {}),
});
/** The model's text as it is written (D36), revealed at a steady pace by Astryx's hook; with reduced motion it shows whole. */
export function StreamingAnswer({ text, headingLevelStart = 2 }: { text: string; headingLevelStart?: 2 | 3 }) {
  const shown = useStreamingText(text, true);
  // Astryx parses what has arrived so far and fades each piece in, so a list or bold text half written is drawn as
  // what it is becoming, not as stray asterisks.
  return (
    <UntrustedMarkdown headingLevelStart={headingLevelStart} isStreaming>
      {shown}
    </UntrustedMarkdown>
  );
}
/** A time as Kalender's pane writes it: "Torsdag 5 november · 13:00–13:30". */
const spanWords = (start: string, end: string) => {
  const day = dayLabel(displayDate(start));
  return `${day.charAt(0).toLocaleUpperCase('sv-SE')}${day.slice(1)}\u00a0· ${timeRange(start, end)}`;
};
/**
 * A decision of the calendar's the answer prepared (`MessageMeta.prepared`, the product owner 2026-11-18): one row
 * under the answer's text. A move says the new time, a cancellation the meeting and its time. Beside a conversation its
 * button is "Visa i kalendern", which opens the meeting on Kalender with "Flytta …" filled in or "Ställ in mötet?"
 * asked; the prepared decision goes in the router's state, never in the address, so Back or a reload never does it
 * again. On the page the decision is made on, `action` is that page's own button instead (null: none, where the page
 * cannot make it). Nothing is saved or cancelled from here: the decision is the person's button on Kalender.
 */
export function PreparedRow({
  prepared,
  action,
}: {
  prepared: Prepared;
  action?: { label: string; onPress: () => void } | null | undefined;
}) {
  const navigate = useNavigate();
  const said =
    prepared.kind === 'calendar.move'
      ? spanWords(prepared.start, prepared.end)
      : `${prepared.event.title}, ${spanWords(prepared.event.start, prepared.event.end)}`;
  // The meeting's own week, where it is read; Kalender then shows the week of a new time.
  const at = new URLSearchParams({ date: displayDate(prepared.event.start), view: 'week' });
  const button =
    action === undefined
      ? {
          label: 'Visa i kalendern',
          onPress: () => navigate(withEntry('/calendar', at, prepared.event.id), { state: { prepared } }),
        }
      : action;
  return (
    <HStack gap={3} vAlign="center" wrap="wrap">
      <Text weight="semibold">{said}</Text>
      {button && <Button size="sm" variant="secondary" label={button.label} onClick={button.onPress} />}
    </HStack>
  );
}
/**
 * Where an answer in the pane beside a page needs more room than the pane has (D141 rules 7 and 10; canvas board
 * AskArende-more): a view, a proposals' week and the sources an answer cites are drawn on the conversation's page, and
 * the pane draws one row that says what it is and leads there. It is also where a person meets what the conversation's
 * page is for. The pane's only: the answer's card on Start is as wide as the page and draws them itself, under
 * "Underlag" (room `card`; the product owner, 2026-12-18, review
 * `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`).
 */
function NeedsRoom({ words, href }: { words: string[]; href: string }) {
  return (
    <Card variant="muted" padding={3}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <VStack gap={0.5}>
          {words.map(w => (
            <Text key={w} type="supporting" color="secondary">
              {w}
            </Text>
          ))}
        </VStack>
        <Button
          size="sm"
          variant="secondary"
          label="Visa i samtalet"
          icon={<Icon icon={ArrowsPointingOutIcon} size="sm" />}
          href={href}
        />
      </HStack>
    </Card>
  );
}
/** What a view under an answer is, in words for the row that leads to it: its title and how many rows it holds. */
const viewWords = (card: Extract<AnswerCard, { kind: 'open' | 'folded' }>) =>
  [card.view.title, rowsSummary(card.rows)].filter(Boolean).join(DOT);
/** What an answer cites, in words for that row: the first source, and how many more. */
const sourceWords = (sources: SourceCitation[]) =>
  sources.length === 1 ? `Källa: ${sources[0]!.label}` : `Källor: ${sources[0]!.label} och ${sources.length - 1} till`;
/**
 * The proposals' week in the transcript (D32): the week's meetings with the drawn times among them, as a list in a ghost
 * bubble, after the `ai-chat` template's card-in-a-bubble. `bare` draws it without the bubble, where the card it stands
 * in is its frame (the answer's card on Start), as `AfterTheTurns` draws its other parts there.
 */
function ProposalWeek({
  thread,
  bare = false,
  dayHeadingLevel = 2,
}: {
  thread: Thread;
  bare?: boolean;
  /**
   * Part of the answer, whose own headings start at 2 under the conversation's h1, and at 3 under the h2 of the answer's
   * card on Start: a day is never two levels down.
   */
  dayHeadingLevel?: 2 | 3;
}) {
  const week = useQuery({ ...calendarWeekQuery(thread.week ?? ''), enabled: !!thread.week });
  const events = week.data?.events ?? EMPTY_EVENTS;
  if (!thread.week) return null;
  const list = (
    <EventList
      from={thread.week}
      items={agendaItems(events, thread.proposals)}
      dayHeadingLevel={dayHeadingLevel}
      label={`Vecka ${weekNumber(thread.week)} med förslagen`}
      accessiblePath="Förslagen bekräftas i ärendet."
    />
  );
  return (
    <ChatMessage sender="assistant" name={<VisuallyHidden>Assistenten</VisuallyHidden>}>
      {bare ? (
        // The message's own content is as wide as what it holds; the week takes the card's width, as the answer does.
        <VStack width="100%">{list}</VStack>
      ) : (
        <ChatMessageBubble variant="ghost" width="100%">
          {list}
        </ChatMessageBubble>
      )}
    </ChatMessage>
  );
}

/** A card a turn is about (D34, H1), read from the same cache as the page, so it is live: tick, attest and undo here and every screen agrees. */
function TurnCard({ id, render }: { id: string; render: (thread: Thread) => ReactNode }) {
  const card = useQuery(threadQuery(id));
  return card.data ? <>{render(card.data)}</> : null;
}

/**
 * A declared view under the answer it belongs to (D38): the capability is read again as the person and drawn by the one
 * view renderer, without its controls, in a card whose header is the view's own (artboard 4: chip, source, count, "Visa
 * allt" at its end). Of its rows the card draws what the turn recorded (`MessageMeta.viewRows`): the rows the answer
 * names, every one of them; or, where the answer is about the read as a whole, its first few. The rows come from the
 * source in the order it gives them, which is the order the answer's sentence implies; the web never sorts them again.
 * They never come from the model's text or the stored conversation. A read that fails leaves the button alone, so the
 * whole view can still be opened, except a chart whose table is gone (`chartTableGone`), which says so in its place. A
 * figure is drawn above it only where the figure belongs to this read (`opens`) and
 * the card is the read as a whole (D54).
 */
/**
 * Several work items a turn is about (the product owner, 2026-11-16): one card of rows, not a whole item each. A whole
 * item carries its buttons, its facts and its events, and three of them push the answer off the screen; a row is the
 * item's name as the link to it, the system it comes from and the line Att göra's row says about it. The item opens
 * beside the conversation, where its buttons are. One item alone is still drawn whole (`TurnCard`): it is the thing the
 * turn is about. Read from the same cache as the page, so a row is the item as it is now.
 */
function TurnCardRow({ id, href }: { id: string; href: string }) {
  const card = useQuery(threadQuery(id));
  const t = card.data;
  // Whom the item concerns, by name, and what its first row says (the period of a leave, an amount): read by the
  // browser as the person, from the item and from the person's own page. None of it is the model's: the model is not
  // given a name or a source's words about a person (D97 item 7, D115), and the row shows them all the same, since
  // the person asking may see them (the product owner, 2026-11-16).
  const about = t
    ? [...(t.subjects ?? []), ...t.items.map(i => i.subject)].find(x => x?.entity === 'person')
    : undefined;
  const who = useQuery({ ...entityDetailQuery('person', about?.key ?? ''), enabled: !!about });
  if (!t) return null;
  const now = new Date().toISOString();
  const facts = [
    who.data?.entity.name,
    t.items[0]?.detail,
    t.trigger.source,
    rowLine(rowFacts(t, now, stockholmDate(now))),
  ].filter(Boolean);
  return (
    <ListItem
      label={
        <Link href={href} color="primary">
          {t.title}
        </Link>
      }
      description={<Text type="supporting">{facts.join(DOT)}</Text>}
    />
  );
}
function TurnCardRows({ ids, hrefFor }: { ids: string[]; hrefFor: (id: string) => string }) {
  return (
    <Card padding={0}>
      <List hasDividers density="compact" aria-label="Ärenden i svaret">
        {ids.map(id => (
          <TurnCardRow key={id} id={id} href={hrefFor(id)} />
        ))}
      </List>
    </Card>
  );
}
const EMBED_ROWS = 5;
/** The read an answer's open card makes, once: the card and the answer's calls ask for it by the same key. */
const embedRead = (view: Pick<ViewRef, 'capability' | 'input'>) => ({
  ...viewQuery(view.capability, Object.keys(view.input).length ? JSON.stringify(view.input) : null),
  retry: false as const,
});
/** A time in a sentence, written as the transcript writes a message's time. */
const ClockTime = ({ value }: { value: string }) => (
  <Timestamp value={value} format="time" hasTooltip={false} type="inherit" color="inherit" />
);
/**
 * Over a read drawn again under its answer, where it counts differently now than when the answer was written ("Ändrat
 * sedan svaret"; the product owner, 2026-12-21, `changedSince`): the answer's words stay as they were written, and this
 * line says that the rows under it were read again, when, and how many there were when the answer was written. Each
 * time says its day where the two fall on different days. Ordinary text drawn with the rows it explains, so the log
 * says it with them, once. `refresh` is the way to an answer that holds, where the answer can be refreshed (D181).
 */
function ChangedSince({
  changed,
  readAt,
  at,
  refresh,
}: {
  changed: Changed;
  readAt: string;
  at: string;
  refresh?: ReactNode;
}) {
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Badge variant="warning" label="Ändrat sedan svaret" />
      <Text type="supporting">
        {`Lästes om ${changed.days ? `${changed.days.now} ` : ''}kl. `}
        <ClockTime value={readAt} />
        {` och har ${changed.now}. När svaret skrevs ${changed.days ? `${changed.days.then} ` : ''}kl. `}
        <ClockTime value={at} />
        {` var de ${changed.then}.`}
      </Text>
      {refresh}
    </HStack>
  );
}
/**
 * "Uppdatera svaret" beside "Ändrat sedan svaret" (D181; plan step 4): the person's own press asks the question again as
 * a turn that only reads, in the same conversation; this answer is never changed. It cannot be pressed while a turn is
 * running, and a refresh that did not go through says so here, where it was pressed, as text the log reads once.
 */
function RefreshAnswer({
  answerId,
  read,
  onPress,
}: {
  answerId: string;
  read: string;
  onPress?: (() => void) | undefined;
}) {
  const talk = useConversation();
  const failed = talk.refreshFailed;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        label="Uppdatera svaret"
        isDisabled={talk.busy || !!talk.waiting}
        onClick={event => {
          const pressed = event.currentTarget;
          void talk.refreshAnswer(answerId, read, () => document.activeElement === pressed);
          onPress?.();
        }}
      />
      {failed?.answerId === answerId && failed.read === read && (
        <HStack gap={1} vAlign="center">
          <Icon icon="warning" color="warning" size="sm" />
          <Text>{failed.message}</Text>
        </HStack>
      )}
    </>
  );
}
/**
 * The view's own word for a read's rows ("pass"), where the person's browser already has an answer of that read, with
 * whatever input: the word is the view's, the same for all of them. The catalogue does not say it, so it is unknown until
 * then, and nothing is read to learn it.
 */
function useKnownNoun(capability: string): ViewNoun | undefined {
  const client = useQueryClient();
  const cache = client.getQueryCache();
  return useSyncExternalStore(
    useCallback(heard => cache.subscribe(notifyManager.batchCalls(heard)), [cache]),
    () => {
      for (const [, answer] of client.getQueriesData<{ view?: View }>({ queryKey: keys.viewRead(capability) }))
        if (answer?.view && 'noun' in answer.view && answer.view.noun) return answer.view.noun;
      return undefined;
    },
  );
}
/** The same for the line of a fold: learnt while it is folded and kept while it is open, so a read its unfolding made does not change its name under the focus. */
function useFoldNoun(capability: string, open: boolean): ViewNoun | undefined {
  const known = useKnownNoun(capability);
  const [noun, setNoun] = useState(known);
  if (!open && known && known !== noun) setNoun(known);
  return noun;
}
/**
 * One read a person may try again where it stands (plan step 5): made again by the browser as the person, never by a
 * model. `tried` is whether they have, `failing` that the last answer was a failure. A new failure changes nothing on
 * the page, so it is announced; rows that come are said by the log they arrive in.
 */
function useReadAgain(view: ViewRef, enabled: boolean) {
  const announce = useAnnounce();
  const read = useQuery({ ...embedRead(view), enabled });
  const [broke, setBroke] = useState(false);
  if (read.isError && !broke) setBroke(true);
  const [tried, setTried] = useState(false);
  return {
    read,
    broke,
    tried,
    failing: !read.isSuccess,
    again: async () => {
      setTried(true);
      if ((await read.refetch()).isError) announce(`${view.title} kunde inte läsas den här gången heller.`);
    },
  };
}
/** The state and the button of a read that did not answer. The button stays once it has, so the focus is never dropped. */
function ReadAgain({
  title,
  failing,
  busy,
  onAgain,
}: {
  title: string;
  failing: boolean;
  busy: boolean;
  onAgain: () => void;
}) {
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      {failing && <Badge variant="warning" label="Kunde inte läsas" />}
      <Button
        size="sm"
        variant="secondary"
        label="Läs igen"
        aria-label={`Läs igen: ${title}`}
        isLoading={busy}
        onClick={onAgain}
      />
    </HStack>
  );
}
/** The words of the way from a read under "Underlag" to its page, by the kind of its view: a list's whole, or the view. */
const openWords = (kind: string | undefined) => (answersWithRows(kind) ? 'Öppna hela listan' : 'Öppna vyn');
function ViewEmbed({
  view,
  rows,
  at,
  answered,
  framed = true,
  headless = false,
  refresh,
  alsoIn,
  hrefFor,
  onShowAll,
}: {
  view: ViewRef;
  rows?: ViewRows | undefined;
  /** When the answer was written, which a figure line is said against. */
  at: string;
  /**
   * How many rows the answer's own read of this view answered when it was written, where that count can be laid beside
   * the read made now (`answeredRows`): where the two differ, "Ändrat sedan svaret" stands over the rows (`changedSince`).
   */
  answered?: number | undefined;
  /** In a card of its own; a folded card is the card itself. */
  framed?: boolean;
  /**
   * In a read's fold under "Underlag" (`ReadFold`; the product owner, 2026-12-18): the fold's line has said the read's
   * name, its system and its count, so the view draws no header, and the way to the view's own page stands under the
   * rows, named by the read it leads to, where that page holds more than the fold (`pageHoldsMore`).
   */
  headless?: boolean;
  /** "Uppdatera svaret", drawn only with "Ändrat sedan svaret" (D181). */
  refresh?: ReactNode;
  /** In which other reads under the answer a row's person is named (`alsoNamed`). */
  alsoIn?: ReadonlyMap<string, string[]> | undefined;
  /** Where the view and its rows lead (D116): a list to its own page, one thing beside the page. */
  hrefFor?: ((view: ViewRef) => string) | undefined;
  onShowAll: () => void;
}) {
  const read = useQuery(embedRead(view));
  // The view's kind, for the words of the way to its page: from the read, else, where it failed, from the catalogue.
  const catalogue = useQuery(areasQuery).data?.views;
  const figure = figureBelongs(view, rows);
  // A cut list unfolds in the card on the person's own press (the product owner, 2026-11-16): the answer no longer
  // repeats the rows, so the card is where all of them are read.
  const [whole, setWhole] = useState(false);
  if (read.isPending) return null;
  // A chart of the working material whose table has expired or was taken away (D176 item 5) cannot be drawn again, and
  // its whole read would be refused too: the answer says so in a line of its own, as it says a table it kept.
  if (chartTableGone(view.capability, read.error))
    return (
      <Text type="supporting" as="p">
        {CHART_GONE}
      </Text>
    );
  // Under "Underlag" the way to the view's own page says what it opens: a list's whole, or the view (D116). Two of them
  // stand in one answer, so each is named by its read as well.
  const kind = read.data?.view?.kind ?? catalogue?.find(v => v.capability === view.capability)?.kind;
  const openLabel = openWords(kind);
  const openPage = (
    <Button
      size="sm"
      variant="secondary"
      label={openLabel}
      aria-label={`${openLabel}: ${view.title}`}
      {...(hrefFor ? { href: hrefFor(view) } : { onClick: onShowAll })}
    />
  );
  if (!read.data?.view)
    return (
      <HStack>
        {headless ? (
          openPage
        ) : hrefFor ? (
          <Button size="sm" label="Visa allt" href={hrefFor(view)} />
        ) : (
          <Button size="sm" label="Visa allt" onClick={onShowAll} />
        )}
      </HStack>
    );
  const marks = rows?.show === 'named' ? rows.marks : undefined;
  const drawn = (
    <DeclaredView
      view={read.data.view}
      output={read.data.output}
      {...(marks ? { only: marks } : whole ? {} : { limit: EMBED_ROWS })}
      heading={view.title}
      headless={headless}
      alsoIn={alsoIn}
      onShowAll={onShowAll}
      showAllHref={hrefFor?.(view)}
      {...(hrefFor ? { hrefFor } : {})}
    />
  );
  const more = !marks && !whole && (rows?.count ?? 0) > EMBED_ROWS;
  const showAll = more && (
    <Button size="sm" variant="secondary" label={`Visa alla ${rows!.count}`} onClick={() => setWhole(true)} />
  );
  // Where the read counts differently now than when the answer was written, the line that says so stands over its rows.
  const changed = changedSince(answered, read.data, read.dataUpdatedAt, at);
  const mark = changed && (
    <ChangedSince changed={changed} readAt={new Date(read.dataUpdatedAt).toISOString()} at={at} refresh={refresh} />
  );
  const leads = headless && pageHoldsMore(read.data.view, read.data.output, rows, EMBED_ROWS);
  const body = headless ? (
    <VStack gap={2}>
      {mark}
      {drawn}
      {(showAll || leads) && (
        <HStack gap={2} wrap="wrap">
          {showAll}
          {leads && openPage}
        </HStack>
      )}
    </VStack>
  ) : more || mark ? (
    <VStack gap={2}>
      {mark}
      {drawn}
      {more && <HStack>{showAll}</HStack>}
    </VStack>
  ) : (
    drawn
  );
  return (
    <VStack gap={3}>
      {/* The figure that belongs to this read is said as a line above it (D54, artboard 3), as the tile on Hem says it. */}
      {figure && <FigureLines select={figure} now={at} />}
      {framed ? <Card>{body}</Card> : body}
    </VStack>
  );
}
/**
 * An older answer's card (D38): kept in its place in the history, folded, saying the view's title, its system and its
 * count as the turn recorded them, so nothing is read to draw it. Unfolding it reads the view as the person, once: the
 * read stays while the conversation is open, so folding and unfolding again reads nothing more. A read that is logged
 * when it is made (`logged-reads.ts`, one person's holdings) is made here only because the person unfolded it. Astryx's
 * Collapsible, the composition of "Varför nu?" and a card's read, gliding what comes after it (`useAnimatedLayout`).
 */
function FoldedCard({
  card,
  at,
  answered,
  animatedLayout,
  hrefFor,
  onShowAll,
}: {
  card: Extract<AnswerCard, { kind: 'folded' }>;
  at: string;
  /** What the answer counted of the card's read, to be laid beside the read made now (`answeredRows`). */
  answered?: number | undefined;
  animatedLayout?: AnimatedLayout | undefined;
  hrefFor?: ((view: ViewRef) => string) | undefined;
  onShowAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const noun = useFoldNoun(card.view.capability, open);
  const line = [card.view.source, rowsSummary(card.rows, noun)].filter(Boolean).join(DOT);
  return (
    <Card padding={3}>
      <Collapsible
        isOpen={open}
        onOpenChange={next => {
          setOpen(next);
          if (next) setAsked(true);
        }}
        chevronPosition="start"
        animatedLayout={animatedLayout}
        trigger={
          <>
            <Text weight="semibold">{card.view.title}</Text>
            {line && <Text type="supporting">{` · ${line}`}</Text>}
          </>
        }
      >
        {asked && (
          <ViewEmbed
            view={card.view}
            rows={card.rows}
            at={at}
            answered={answered}
            framed={false}
            hrefFor={hrefFor}
            onShowAll={onShowAll}
          />
        )}
      </Collapsible>
    </Card>
  );
}
/** An answer's card where it is drawn in the message (`answerCard`): open and read, or folded; a button is drawn with the answer's other buttons. */
function AnswerView({
  card,
  at,
  answered,
  animatedLayout,
  hrefFor,
  onShowAll,
}: {
  card: AnswerCard | undefined;
  at: string;
  /** What the answer counted of the card's read, to be laid beside the read made now (`answeredRows`). */
  answered?: number | undefined;
  animatedLayout?: AnimatedLayout | undefined;
  hrefFor?: ((view: ViewRef) => string) | undefined;
  onShowAll: () => void;
}) {
  if (card?.kind === 'open')
    return (
      <ViewEmbed
        view={card.view}
        rows={card.rows}
        at={at}
        answered={answered}
        hrefFor={hrefFor}
        onShowAll={onShowAll}
      />
    );
  if (card?.kind === 'folded')
    return (
      <FoldedCard
        card={card}
        at={at}
        answered={answered}
        animatedLayout={animatedLayout}
        hrefFor={hrefFor}
        onShowAll={onShowAll}
      />
    );
  return null;
}
/**
 * A read an answer rests on, under "Underlag" (the product owner, 2026-12-18, board Svar variant a, review
 * `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`; every read that can be opened again, the
 * product owner, 2026-12-21, `groundsOf`): a card that unfolds where it stands, composed as `FoldedCard` is, reading
 * the read with its own input as the person. The view the newest answer recorded is open from the start and read at
 * once, with the rows its text may not hold; every other read is folded and read only once the person unfolds it, once:
 * folding and unfolding again reads nothing more. Nothing opens or closes it but the person. Its line says the read's
 * name, its system, the days its input names where another read of the same capability stands beside it (`days`), and
 * its count: a fold open from the start says the whole read's in the view's own word once the read has answered
 * (`heldNow`: "Inga frånvarande" where it holds nothing), before that what the turn counted; a fold read on
 * the person's unfolding keeps what the turn counted. What the turn counted is said in the view's own word where the
 * browser knows it (`useFoldNoun`), learnt only while folded, so the name does not change under the focus. The read is the
 * embed's own, asked for by the same key (`embedRead`), so it is made once. Where it could not be read now, the fold says
 * so and offers to read it again; `onRead` tells the section that the person's browser has this read.
 */
function ReadFold({
  view,
  rows,
  open: initially,
  reopened = false,
  days,
  at,
  answered,
  refresh,
  alsoIn,
  onRead,
  animatedLayout,
  hrefFor,
  onShowAll,
}: {
  view: ViewRef;
  rows?: ViewRows | undefined;
  /** Open and read from the start. */
  open: boolean;
  /** Drawn again after the refresh the person pressed for in it did not go through: open as they had it. */
  reopened?: boolean;
  days?: string | undefined;
  at: string;
  /**
   * What the answer counted of this read, to be laid beside the read made now (`answeredRows`): said over the rows once
   * they are read, never in the fold's line, whose name does not change under the focus.
   */
  answered?: number | undefined;
  refresh?: ReactNode;
  alsoIn?: ReadonlyMap<string, string[]> | undefined;
  onRead: () => void;
  animatedLayout?: AnimatedLayout | undefined;
  hrefFor?: ((view: ViewRef) => string) | undefined;
  onShowAll: () => void;
}) {
  const [open, setOpen] = useState(initially || reopened);
  const [asked, setAsked] = useState(initially || reopened);
  useEffect(() => {
    if (asked) onRead();
  }, [asked, onRead]);
  // How it stood when it was drawn: on the conversation's page an answer grows older while the page is open, and neither
  // the fold nor its line changes for that.
  const [first] = useState(initially);
  const { read, broke, failing, again } = useReadAgain(view, asked);
  // A list read now says what it holds now, or nothing where that is not known; before it has answered, and for a fold
  // read on the person's unfolding, what the turn counted.
  const noun = useFoldNoun(view.capability, open);
  const count = first && read.data?.view ? heldNow(read.data.view, read.data.output) : rowsSummary(rows, noun);
  const line = [view.source, days, count].filter(Boolean).join(DOT);
  return (
    <Card padding={3}>
      <Collapsible
        isOpen={open}
        onOpenChange={next => {
          setOpen(next);
          if (next) setAsked(true);
        }}
        chevronPosition="start"
        animatedLayout={animatedLayout}
        trigger={
          <>
            <Text weight="semibold">{view.title}</Text>
            {line && <Text type="supporting">{` · ${line}`}</Text>}
          </>
        }
      >
        {asked && (
          <VStack gap={2}>
            {broke && !chartTableGone(view.capability, read.error) && (
              <ReadAgain title={view.title} failing={failing} busy={read.isFetching} onAgain={() => void again()} />
            )}
            <ViewEmbed
              view={view}
              rows={rows}
              at={at}
              answered={answered}
              framed={false}
              headless
              refresh={refresh}
              alsoIn={alsoIn}
              hrefFor={hrefFor}
              onShowAll={onShowAll}
            />
          </VStack>
        )}
      </Collapsible>
    </Card>
  );
}
/**
 * A read an answer rests on that cannot be opened here (`OtherRead`, `groundsOf`): one that did not answer, one
 * whose view is not declared (D38), one kept without its input (too long to keep), and every read but the view of an
 * answer written before the reads were kept with their inputs, which keeps only which capability it read and how many
 * rows it answered. It is named and never unfolds. Its system, the days its input names where another read of the same
 * capability stands beside it (`days`), and its count follow its name; one that did not answer says so. `end` is the way
 * to the whole read, where the turn has one (a view that is not declared, or whose rows the answer is not about). One
 * that did not answer and was kept with its input is a `FailedRead` instead.
 */
function ReadRow({
  read,
  system,
  days,
  end,
}: {
  read: OtherRead;
  system: string | undefined;
  days?: string | undefined;
  end?: ReactNode;
}) {
  const noun = useKnownNoun(read.capability);
  const line = [system, days, !read.failed && read.rows !== undefined ? countedOrNone(read.rows, noun) : null]
    .filter(Boolean)
    .join(DOT);
  return (
    <Card padding={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text weight="semibold">{read.title}</Text>
        {line && <Text type="supporting">{`· ${line}`}</Text>}
        {read.failed && <Badge variant="warning" label="Kunde inte läsas" />}
        {end}
      </HStack>
    </Card>
  );
}
/**
 * A read that did not answer the turn, kept with its input (`Ground` `again`; plan step 5): the person may read it again
 * where it stands, as themselves. Once it answers, its rows stand under its name; the answer's words are what they were.
 */
function FailedRead({
  view,
  days,
  at,
  hrefFor,
  onShowAll,
}: {
  view: ViewRef;
  days?: string | undefined;
  at: string;
  hrefFor?: ((view: ViewRef) => string) | undefined;
  onShowAll: () => void;
}) {
  const { read, tried, failing, again } = useReadAgain(view, false);
  const line = [view.source, days].filter(Boolean).join(DOT);
  const has = tried && !!read.data?.view;
  return (
    <Card padding={3}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text weight="semibold">{view.title}</Text>
          {line && <Text type="supporting">{`· ${line}`}</Text>}
          <ReadAgain
            title={view.title}
            failing={!tried || failing}
            busy={read.isFetching}
            onAgain={() => void again()}
          />
        </HStack>
        {has && <ViewEmbed view={view} at={at} framed={false} headless hrefFor={hrefFor} onShowAll={onShowAll} />}
      </VStack>
    </Card>
  );
}
/** One entry under "Underlag": what it draws, told what the section knows of the reads beside it. */
interface Entry {
  key: string;
  /** The read, where its rows may be laid beside another read's (`connectedRead`, `alsoNamed`). */
  beside?: ViewRef | undefined;
  draw: (section: { alsoIn: ReadonlyMap<string, string[]> | undefined; onRead: () => void }) => ReactNode;
}
/**
 * What an answer rests on, on Start and on the conversation's page (the product owner, 2026-12-18, board Svar variant
 * a): under the one word "Underlag", in place of the line of calls and the row "Visa i samtalet" the pane draws, a
 * list of what the answer read, each in a card of its own (`entries`: a read that can be opened again a fold, any
 * other a row, `groundsOf`; the product owner, 2026-12-21), and under it the sources the answer cites, in the line the
 * conversation's page draws. The card on Start holds one, a region; a conversation holds one for each answer, so there
 * it is a named group and no landmark (`group`).
 *
 * Two reads the person's browser has both read here say on their rows which people the other names too (`alsoNamed`; plan
 * step 7). Nothing is read for that: a folded read is laid beside nothing until the person unfolds it.
 */
function Underlag({ entries, sources, group }: { entries: Entry[]; sources: SourceCitation[]; group: boolean }) {
  const id = useId();
  const [has, setHas] = useState<ReadonlySet<string>>(new Set());
  const onRead = useCallback((key: string) => setHas(was => (was.has(key) ? was : new Set(was).add(key))), []);
  const beside = entries.flatMap(e => (e.beside && has.has(e.key) ? [{ key: e.key, view: e.beside }] : []));
  const answers = useQueries({ queries: beside.map(b => ({ ...embedRead(b.view), enabled: false })) });
  const also = alsoNamed(
    beside.flatMap(({ key, view }, i) => {
      const answer = answers[i];
      return answer?.isSuccess && answer.data.view
        ? [
            {
              key,
              capability: view.capability,
              title: view.title,
              input: view.input,
              view: answer.data.view,
              output: answer.data.output,
            },
          ]
        : [];
    }),
  );
  return (
    <VStack gap={2} {...(group ? { role: 'group' } : { as: 'section' as const })} aria-labelledby={id}>
      <Text type="eyebrow" id={id}>
        Underlag
      </Text>
      {entries.length > 0 && (
        <VStack gap={2} role="list">
          {entries.map(e => (
            <VStack key={e.key} role="listitem">
              <Drawn entry={e} alsoIn={also.get(e.key)} onRead={onRead} />
            </VStack>
          ))}
        </VStack>
      )}
      {sources.length > 0 && <Sources sources={sources} />}
    </VStack>
  );
}
/** An entry with its own steady `onRead`, so a fold tells the section once. */
function Drawn({
  entry,
  alsoIn,
  onRead,
}: {
  entry: Entry;
  alsoIn: ReadonlyMap<string, string[]> | undefined;
  onRead: (key: string) => void;
}) {
  const { key } = entry;
  const read = useCallback(() => onRead(key), [onRead, key]);
  return <>{entry.draw({ alsoIn, onRead: read })}</>;
}
/**
 * What a written turn read (D122 item 8, `MessageMeta.reads`), as the calls its pending turn showed (D126 item 5): the
 * read's title, the system it went to and whether it answered. What the read held is never kept, so nothing more is
 * said. The read the answer's card is (`said`, `systemSaidBy`) names no system here: the card under it does. A turn from before the reads were kept names its view, when it had one. After the reads, what the turn did with
 * its working material (`MessageMeta.materialSteps`, D176 item 5), in the words its steps ended with, each item named
 * as the conversation names it (`nameOf`); the answer keeps no system for them, so they name none.
 */
function readCalls(
  m: ThreadMessage,
  titleOf: (capability: string) => string | undefined,
  systemOf: (capability: string) => string | undefined,
  nameOf: Parameters<typeof materialStepWords>[1],
  said?: string,
): ChatToolCallItem[] {
  // A turn that kept its material steps kept its reads too: its chart is a step of the material, never a read.
  const reads =
    m.meta?.reads ?? (m.meta?.view && !m.meta.materialSteps ? [{ capability: m.meta.view.capability }] : []);
  const calls = reads.map((r, i) => {
    const status = 'failed' in r && r.failed ? ('error' as const) : ('complete' as const);
    const title = titleOf(r.capability) ?? (m.meta?.view?.capability === r.capability ? m.meta.view.title : undefined);
    const target = r.capability === said ? undefined : systemOf(r.capability);
    return {
      key: `${m.id}:${i}`,
      name: title ? callWords(title, status) : status === 'error' ? 'Kunde inte läsa' : 'Läste',
      ...(target ? { target } : {}),
      status,
    };
  });
  const material = (m.meta?.materialSteps ?? []).map((s, i) => ({
    key: `${m.id}:material:${i}`,
    name: materialStepWords(s, nameOf),
    status: s.failed ? ('error' as const) : ('complete' as const),
  }));
  return [...calls, ...material];
}
/** Clew's own turn names itself (boards Samtal and SamtalVerktyg); what it read is said by its calls. */
const CLEW = 'Assistenten';
/**
 * In the place of an answer that is no longer sent (D150): it was about a person or a unit the reader may no longer be
 * asked about, as when somebody who reported to them has another manager now. The server sends nothing of the answer,
 * so the line is all there is to draw: the question above it and every other answer of the conversation stand.
 */
export const WITHHELD_ANSWER =
  'Svaret visas inte längre. Det handlar om en person eller en enhet som du inte längre får fråga om.';
/** Under a question in another system's assistant's panel that Clew sent on from the conversation (D128 item 2). */
const FROM_CONVERSATION = 'Från samtalet med assistenten';
/** The answer's place while nothing of it is written yet (board SamtalVerktyg). */
function HeldAnswer() {
  return (
    <VStack gap={2}>
      <Skeleton width="72%" height={14} />
      <Skeleton width="48%" height={14} index={1} />
    </VStack>
  );
}

/**
 * What an assistant's turn draws in its message (D36, D126 item 5, D141 rule 7, D138 items 8 and 9): the transcript's
 * turns and the answer under Hem's line draw it alike, so an answer reads the same wherever it stands. The message
 * itself, with its name, is the place's.
 *
 * On its way (`pending`): every read as a call with its own status, and its time once it has answered; the answer's
 * place held until something is known, then its text as it is written; another system's assistant's on a surface of its
 * own. Written (`message`, Clew's own answer): the reads it made, its words with the sources it cites as numbered
 * citations, a prepared decision's row, a prepared tool start's row (D176 item 3), then what the answer is about. On the
 * conversation's page (`room` `page`) that is the source line, the work items, the view's card and an action's draft as
 * a card under the answer; beside a page (`pane`, `aside`) an action the assistant filled in is a row in the answer,
 * the work items are rows, and a view and the sources need room: one row says what they are and leads to the
 * conversation's page (`wholeHref`). A place that draws the work items its own way gives them as `items` (Hem's rows).
 *
 * On the conversation's page an answer that kept its reads with their inputs draws the same "Underlag" as the card on
 * Start, by the same mapping, in the place of its calls, its source line and its view's card (`drawsUnderlag`; plan step
 * 2, 2026-12-22); an older answer keeps them.
 *
 * In the answer's card on Start (`card`, as wide as the page's column; the product owner, 2026-12-18, board Svar
 * variant a, review `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`) the parts are the pane's,
 * except what the answer rests on: no calls over a written answer and no row "Visa i samtalet", but under the work
 * items the section "Underlag", where every read the answer rests on that can be opened again is a fold that unfolds
 * where it stands (`ReadFold`; the product owner, 2026-12-21): the view the turn recorded open for the newest answer,
 * every other read folded and read only once the person unfolds it. A read that cannot be opened again is a row that
 * names it (`ReadRow`): one that failed, or whose view is not declared, and every read but the view of an answer written
 * before the reads were kept with their inputs (`groundsOf`). Then what the turn did with its working material a row
 * each, and under them the sources the answer cites. A turn on its way draws its calls as everywhere.
 *
 * The parts stand in the same places on the way and once written, so the calls and the answer's place become the
 * written ones in place: the log speaks the answer once (D36, 4.1.3) and the calls stay as the person left them. `bare`
 * draws the answer without its bubble, with its time line under it, where the card it stands in is its frame (Hem’s answer).
 */
export function AssistantTurn({
  pending,
  message: m,
  room = 'page',
  headingStart,
  bare = false,
  latest = false,
  replaced = false,
  recordReplaced = false,
  items,
  renderCard,
  cardHref,
  prepared,
  wholeHref,
  viewHref,
  onOpenView,
  onRefresh,
  animatedLayout,
}: {
  /** The turn on its way; while there is one it is what is drawn. */
  pending?: PendingTurn | null | undefined;
  /** Clew's own written answer. */
  message?: ThreadMessage | null | undefined;
  /**
   * Where the answer stands: the conversation's page, the pane beside a page, the panel of another system's assistant,
   * or the answer's card on Start, as wide as the page's column.
   */
  room?: 'page' | 'pane' | 'aside' | 'card';
  /** The level of the answer's first heading, under the heading of the place it stands in. */
  headingStart: 2 | 3;
  bare?: boolean;
  /** The newest answer: its view is read and drawn open, an older one's folded (`answerCard`). */
  latest?: boolean;
  /** A newer draft of the same action on the same item stands further down (D112 item 8). */
  replaced?: boolean;
  /** A newer draft of the same action about the same record stands further down (D137). */
  recordReplaced?: boolean;
  /** The work items the answer names, drawn by the place in the stead of the turn's own (`MessageMeta.cards`). */
  items?: ReactNode;
  renderCard?: ((thread: Thread) => ReactNode) | undefined;
  cardHref?: ((threadId: string) => string) | undefined;
  prepared?: ((prepared: Prepared) => ReactNode) | undefined;
  wholeHref?: string | undefined;
  viewHref?: ((view: ViewRef) => string) | undefined;
  onOpenView?: ((view: ViewRef) => void) | undefined;
  /** The person pressed "Uppdatera svaret" (D181), where the button leaves with the answer: the place moves the focus. */
  onRefresh?: (() => void) | undefined;
  animatedLayout?: AnimatedLayout | undefined;
}) {
  const talk = useConversation();
  const marks = useMarks();
  const views = useQuery(areasQuery).data?.views;
  const titleOf = (capability: string) => views?.find(v => v.capability === capability)?.title;
  const systemOf = (capability: string) => marks.system(capability.slice(0, capability.indexOf('.')))?.source;
  // The card is drawn under a written answer on the conversation's own page. Its read is the card's own, asked for by
  // the same key, so the calls know whether the card came back with its head, which says the system.
  const card = answerCard(m?.meta, latest);
  const rests = drawsUnderlag(m?.meta, room);
  const drawsCard = !!m && room === 'page' && !rests && m.meta?.withheld !== 'about' && !addsNothing(m);
  const opened = useQuery({
    ...embedRead(card?.view ?? { capability: '', input: {} }),
    enabled: drawsCard && card?.kind === 'open',
  });
  if (pending)
    return (
      <>
        {pending.steps.length > 0 && (
          <ChatToolCalls
            calls={pending.steps.map(stepCall)}
            defaultIsExpanded
            label={`Assistenten arbetar · ${pending.steps.length} steg`}
          />
        )}
        {/* While another system's assistant writes the answer Clew's assistant asked for (D177 item 9), that answer's
            place is the one held, above this; Clew's own words come under it once it is kept. */}
        {consulting(pending) && !pending.answer ? null : pending.handed ? (
          <AssistantAnswer handover={{ source: pending.handed.source }} isHeld={!pending.answer}>
            {pending.answer ? (
              <StreamingAnswer text={keepLines(pending.answer)} headingLevelStart={headingStart} />
            ) : (
              <HeldAnswer />
            )}
          </AssistantAnswer>
        ) : bare ? (
          pending.answer ? (
            <StreamingAnswer text={pending.answer} headingLevelStart={headingStart} />
          ) : (
            <HeldAnswer />
          )
        ) : (
          <ChatMessageBubble variant="ghost" width="100%">
            {pending.answer ? (
              <StreamingAnswer text={pending.answer} headingLevelStart={headingStart} />
            ) : (
              <HeldAnswer />
            )}
          </ChatMessageBubble>
        )}
      </>
    );
  if (!m) return null;
  // D150: an answer the server no longer sends is a line in its place, wherever an answer is drawn.
  if (m.meta?.withheld === 'about') return <ChatSystemMessage>{WITHHELD_ANSWER}</ChatSystemMessage>;
  const pane = room !== 'page';
  // The items a step of the working material names, by the names the conversation gave them (D176 item 5).
  const nameOf = materialNames([...(talk.conversation?.messages ?? []), m], talk.material.listed);
  // An answer that adds nothing draws no card, and beside a page the card is not drawn: there the calls keep their systems.
  const unread = opened.isError || (opened.isSuccess && !opened.data?.view);
  const calls = readCalls(m, titleOf, systemOf, nameOf, drawsCard ? systemSaidBy(card, unread) : undefined);
  const sources = m.meta?.sources ?? [];
  // The way to the whole read of a view the answer does not draw (`answerCard` `button`): at the end of its read's row
  // under "Underlag", in the words the folds there have, elsewhere with the answer's other buttons.
  const showLabel =
    card?.kind !== 'button'
      ? undefined
      : rests
        ? openWords(views?.find(v => v.capability === card.view.capability)?.kind)
        : card.view.declared
          ? 'Visa allt'
          : `Visa ${card.view.title.toLowerCase()}`;
  const showButton = card?.kind === 'button' && showLabel && (
    <Button
      size="sm"
      label={showLabel}
      {...(rests ? { 'aria-label': `${showLabel}: ${card.view.title}` } : {})}
      {...(viewHref ? { href: viewHref(card.view) } : { onClick: () => onOpenView?.(card.view) })}
    />
  );
  // Under "Underlag": every read the answer rests on, a fold where it can be opened again and a row where it cannot
  // (`groundsOf`), then what the turn did with its working material, whose words say a failure themselves.
  const grounds = rests
    ? groundsOf(m.meta, latest, {
        titleOf,
        declares: capability => !!views?.find(v => v.capability === capability)?.kind,
        systemOf,
      })
    : [];
  // The way to the whole read of a view the answer does not draw is under "Underlag": at the end of its read's row, or
  // inside the read's fold where the answer is about rows the view would not name.
  const shownInRow = card?.kind === 'button' && grounds.some(g => (g.kind === 'row' ? g.button : g.recorded));
  // "Uppdatera svaret" beside a read that has changed, where the server would take it and no later answer is its refresh (D181).
  const renewable = rests && !!talk.conversation && refreshable(talk.conversation, m.id);
  const failedAt = talk.refreshFailed?.answerId === m.id ? talk.refreshFailed.read : null;
  const entries: Entry[] = rests
    ? [
        ...grounds.map(g => ({
          key: g.key,
          beside: g.kind === 'fold' && connectedRead(m.meta, g.view) ? g.view : undefined,
          draw: ({ alsoIn, onRead }: Parameters<Entry['draw']>[0]) =>
            g.kind === 'fold' ? (
              <ReadFold
                view={g.view}
                rows={g.rows}
                open={g.open}
                reopened={failedAt === g.key}
                days={g.days}
                at={m.createdAt}
                answered={answeredRows(m.meta, g.view)}
                refresh={renewable ? <RefreshAnswer answerId={m.id} read={g.key} onPress={onRefresh} /> : undefined}
                alsoIn={alsoIn}
                onRead={onRead}
                animatedLayout={animatedLayout}
                hrefFor={viewHref}
                onShowAll={() => onOpenView?.(g.view)}
              />
            ) : g.again ? (
              <FailedRead
                view={g.again}
                days={g.days}
                at={m.createdAt}
                hrefFor={viewHref}
                onShowAll={() => onOpenView?.(g.again!)}
              />
            ) : (
              <ReadRow read={g.read} system={g.system} days={g.days} end={g.button ? showButton : undefined} />
            ),
        })),
        ...(m.meta?.materialSteps ?? []).map((s, i) => ({
          key: `material:${i}`,
          draw: () => (
            <Card padding={3}>
              <Text>{materialStepWords(s, nameOf)}</Text>
            </Card>
          ),
        })),
      ]
    : [];
  // Keyed by the answer, so a fold the person closed is not carried over to the next answer's read.
  const underlag =
    rests && (entries.length > 0 || sources.length > 0) ? (
      <Underlag key={m.id} entries={entries} sources={sources} group={room === 'page'} />
    ) : null;
  // Clew's assistant may add nothing under the answers it consulted (D177 item 9): what it read, and no empty bubble.
  if (addsNothing(m)) return <>{rests ? underlag : calls.length > 0 && <ChatToolCalls calls={calls} />}</>;
  // The item a turn's draft belongs to is not drawn whole above the draft (the product owner, 2026-11-16): the draft
  // names it and opens the action's dialog itself.
  const drafted = isActionDraft(m.meta?.draft) ? m.meta!.draft!.threadId : null;
  // Beside a work item, the item itself is no row of the answer: the row would lead to the page the person is on.
  const here = pane ? openItemId(window.location.pathname, window.location.search) : null;
  // Nor is an item the assistant carried an action out on: the receipt's row is that item (`actedItems`).
  const acted = actedItems(m.meta?.acts);
  const cards = (m.meta?.cards ?? []).filter(id => id !== drafted && id !== here && !acted.has(id));
  const time = (
    <ChatMessageMetadata
      timestamp={<Timestamp value={m.createdAt} format="time" hasTooltip={false} />}
      footer={answerFooter(m.meta)}
    />
  );
  // An action the assistant filled in (D138 item 8): beside a page a row under the answer's words, in the answer's
  // bubble as the other rows there; on the conversation's page the card under the answer it has always been.
  const actionDraft = isActionDraft(m.meta?.draft) ? (
    <ActionDraftCard draft={m.meta!.draft as ActionDraftRef} at={m.createdAt} replaced={replaced} compact={pane} />
  ) : null;
  const recordDraft = m.meta?.recordDraft ? (
    <RecordDraftCard
      draft={m.meta.recordDraft}
      fresh={talk.latest?.recordDraft}
      replaced={recordReplaced}
      compact={pane}
    />
  ) : null;
  // A tool's start the answer prepared (D176 item 3): one card in the answer wherever it stands, with what was filled in
  // as the message keeps it, live and read again alike (`preparedToolOf`).
  const tool = preparedToolOf(m);
  const kept = (m.meta?.material?.items ?? []).filter(i => i.kind === 'table');
  // Beside a page, what needs room is said in one row that leads to the conversation's page (D141 rule 7).
  const roomy = pane
    ? [...(card && card.kind !== 'button' ? [viewWords(card)] : []), ...(sources.length ? [sourceWords(sources)] : [])]
    : [];
  const body = (
    <VStack gap={3}>
      <UntrustedMarkdown
        headingLevelStart={headingStart}
        {...(m.meta?.sources?.length
          ? { sources: citationSources(m.meta.sources), citationStyle: 'number' as const }
          : {})}
      >
        {m.body}
      </UntrustedMarkdown>
      {m.meta?.prepared && (prepared ? prepared(m.meta.prepared) : <PreparedRow prepared={m.meta.prepared} />)}
      {tool && <PreparedTool start={tool} animatedLayout={animatedLayout} />}
      {/* A read too long for the model that the turn kept as a table of the working material (D176 item 5): facts only. */}
      {kept.map(t => (
        <Text key={t.ref} type="supporting" as="p">
          {keptWords(t)}
        </Text>
      ))}
      {/* What the assistant carried out alone in the turn (D176 item 8): its receipt, with the way back while there is
          one, part of the answer wherever it is drawn. */}
      {m.meta?.acts && m.meta.acts.length > 0 && <AnswerActs acts={m.meta.acts} />}
      {pane && actionDraft}
      {pane && recordDraft}
      {!pane && !rests && sources.length > 0 && <Sources sources={sources} />}
      {/* A whole work item has no room beside a page: there one item is a row too, its name the link to it. */}
      {items !== undefined ? (
        items
      ) : cards.length > 1 || (cards.length > 0 && (pane || m.meta?.cardsAs === 'rows')) ? (
        <TurnCardRows
          ids={cards}
          hrefFor={id => cardHref?.(id) ?? itemPageHref(id, window.location.pathname + window.location.search)}
        />
      ) : (
        cards.map(id => <TurnCard key={id} id={id} render={renderCard ?? (() => null)} />)
      )}
      {rests ? (
        underlag
      ) : pane ? (
        roomy.length > 0 && wholeHref && <NeedsRoom words={roomy} href={wholeHref} />
      ) : (
        <AnswerView
          card={card}
          at={m.createdAt}
          answered={card && answeredRows(m.meta, card.view)}
          animatedLayout={animatedLayout}
          hrefFor={viewHref}
          onShowAll={() => onOpenView?.(m.meta!.view!)}
        />
      )}
      {((card?.kind === 'button' && !shownInRow) || (!pane && m.meta?.sources?.length)) && (
        <HStack gap={2} wrap="wrap">
          {!shownInRow && showButton}
          {!pane && m.meta?.sources && m.meta.sources.length > 0 && (
            <Button
              size="sm"
              label="Lägg under Behöver dig"
              isDisabled={talk.busy}
              clickAction={() => talk.makeCard(m.id)}
            />
          )}
        </HStack>
      )}
    </VStack>
  );
  return (
    <>
      {calls.length > 0 && !rests && <ChatToolCalls calls={calls} />}
      {bare ? (
        // Without its bubble the answer still says when it came and which model wrote it, as the transcript does
        // (the product owner, 2026-11-20).
        <>
          {body}
          {time}
        </>
      ) : (
        <ChatMessageBubble variant="ghost" width="100%" metadata={time}>
          {body}
        </ChatMessageBubble>
      )}
      {actionDraft
        ? !pane && actionDraft
        : m.meta?.draft && (
            <ChatSystemMessage icon={<Icon icon="warning" color="warning" size="sm" />}>
              Utkast i ärendet. Inget är skickat förrän du trycker på knappen i ärendet.
            </ChatSystemMessage>
          )}
      {!pane && recordDraft}
    </>
  );
}

/**
 * What stands after the turns (D32, D141 rule 7): the week a proposal answer drew its times in, Clew's own actions to
 * confirm, and what was done, with Ångra while it can be undone. On the conversation's page and in the answer's card on
 * Start (`card`, as wide as the page's column; the product owner, 2026-12-18) the week is drawn whole; beside a page it
 * needs room, and one row leads to the conversation's page (`wholeHref`). Nothing of it while a turn is on its way.
 * `bare` draws them without their bubbles, as `AssistantTurn` does.
 */
export function AfterTheTurns({
  room = 'page',
  bare = false,
  headingStart = 2,
  wholeHref,
}: {
  room?: 'page' | 'pane' | 'aside' | 'card';
  bare?: boolean;
  /** The level of the week's day headings, the answer's first under the heading of the place it stands in. */
  headingStart?: 2 | 3;
  wholeHref?: string | undefined;
}) {
  const talk = useConversation();
  const { done, busy, pending } = talk;
  // D150: what the latest answer drew goes with the answer (`shownLatest`): the week and the draft it came with are
  // not drawn from the response the page still has once the server no longer sends that answer.
  const latest = shownLatest(talk.latest, talk.conversation);
  // A proposal answer names its thread; the draft carries it. Either way the week is drawn under the answer. The named thread comes from the cache the answer wrote it into.
  const forslagId = latest?.forslag?.threadId ?? null;
  const forslag = useQuery({ ...threadQuery(forslagId ?? ''), enabled: !!forslagId });
  const weekThread = latest?.draft?.thread ?? (forslagId ? (forslag.data ?? null) : null);
  const pane = room !== 'page';
  const wide = room === 'card';
  const bubble = (content: ReactNode) =>
    bare ? (
      content
    ) : (
      <ChatMessageBubble variant="ghost" width="100%">
        {content}
      </ChatMessageBubble>
    );
  return (
    <>
      {!pending &&
        weekThread &&
        weekThread.proposals.some(p => p.status === 'proposed') &&
        (!pane || wide ? (
          <ProposalWeek thread={weekThread} bare={bare} dayHeadingLevel={headingStart} />
        ) : (
          weekThread.week &&
          wholeHref && (
            <ChatMessage sender="assistant" name={<VisuallyHidden>{CLEW}</VisuallyHidden>}>
              {bubble(<NeedsRoom words={[`Vecka ${weekNumber(weekThread.week)} med förslagen`]} href={wholeHref} />)}
            </ChatMessage>
          )
        ))}
      {!pending && latest && latest.clewActions.length > 0 && (
        <ChatMessage sender="assistant" name={<VisuallyHidden>{CLEW}</VisuallyHidden>}>
          {/* A proposal waits for a decision: the same "att bekräfta" as a draft on a card, nothing is done until the black button. */}
          {bubble(
            <VStack gap={2}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Badge variant="warning" icon={<Icon icon="warning" size="sm" />} label="Att bekräfta" />
                <Text type="supporting">Inget görs förrän du trycker. Ångra i 10 min efteråt.</Text>
              </HStack>
              <List density="compact" listStyle="decimal" aria-label="Att bekräfta">
                {latest.clewActions.map(a => (
                  <ListItem
                    key={a.n}
                    label={<Text>{a.label}</Text>}
                    description={
                      <Text type="supporting">
                        {a.kind === 'dismiss'
                          ? 'Ärendet avfärdas och hamnar under Klart'
                          : 'Ärendet tas upp i morgon 06:00 i stället'}
                      </Text>
                    }
                  />
                ))}
              </List>
              <HStack gap={2} wrap="wrap">
                <Button
                  size="sm"
                  variant="primary"
                  label={latest.clewActions.length === 1 ? 'Gör det' : 'Gör båda'}
                  isDisabled={busy}
                  clickAction={() => talk.performActions(latest.clewActions)}
                />
                <Button size="sm" variant="ghost" label="Avbryt" onClick={talk.cancelActions} />
              </HStack>
            </VStack>,
          )}
        </ChatMessage>
      )}
      {done && (
        <ChatSystemMessage icon={<Icon icon="check" size="sm" color="success" />}>
          {done.text}
          {done.undo && (
            <>
              {' '}
              <Button size="sm" variant="ghost" label="Ångra" clickAction={done.undo} />
            </>
          )}
        </ChatSystemMessage>
      )}
    </>
  );
}
/**
 * The transcript (D31; D126, boards Samtal, SamtalVerktyg, SamtalEneoFraga and SamtalEneo): the conversation in the
 * `ai-chat` template's message list. The person's chips sit above their bubble as tokens, except the thing the
 * conversation is about, which stands beside it; Clew answers on the page itself under its name, with the reads it made
 * as tool calls and a read's result as a card whose names are links; another system's assistant answers on a surface of
 * its own. While a turn runs every call is a row with its own status and the answer's place is held. A proposal to
 * confirm is plain content in a ghost bubble (one warning badge, the rows, two buttons), and what was done is a system
 * message with Ångra. The answer is the card (H1): a turn about an open card draws that card in the turn, under its
 * sentence, with the card's own rows and buttons; it is drawn once per conversation and stays live.
 *
 * Beside a page (`room="pane"`, D141 "One component" and rule 7) the same transcript is drawn compact, and an answer is
 * text, a few named rows as links, or one row for an action the assistant filled in: the steps while it reads, the
 * answer's words, a draft and Clew's own confirmations stay; work items become their rows; a view, a proposals' week and
 * the sources become one row each that leads to the conversation's page, where there is room for them.
 *
 * In the panel of another system's assistant beside a conversation (`room="aside"`, D128 item 2) it is that assistant's
 * own exchange, drawn as beside a page: every message it is given, none of the lines that say whom the conversation
 * turns to, and a question says only whether Clew sent it on from the conversation. The panel's heading names the
 * assistant and leads to its system, so an answer carries the name unseen and no link of its own; what Clew says there
 * (a system that did not answer, a question held on its way out) is named as Clew's, as in the transcript.
 */
export function Transcript({
  onOpenView,
  renderCard,
  viewHref,
  about,
  firstLine,
  asideHref,
  asideOpen,
  cardHref,
  room = 'page',
  prepared,
  conversationHref,
}: {
  onOpenView: (view: ViewRef) => void;
  renderCard: (thread: Thread) => ReactNode;
  viewHref?: (view: ViewRef) => string;
  /**
   * The chips of the thing the conversation is about, beside the transcript: not drawn again as a token above each
   * question, and sent with a follow-up as with any question here.
   */
  about?: ChipRef[] | undefined;
  /**
   * Under the first question, in its metadata line: whom the conversation is about ("om Johan Byström"), for a person or
   * a unit, which no chip above the question names, so the transcript reads alone when it is read later.
   */
  firstLine?: string | undefined;
  /**
   * The address that puts an assistant's own exchange beside the transcript: the way on with another system's
   * assistant under its answer. Absent where nothing can stand beside the transcript.
   */
  asideHref?: ((assistant: string) => string) | undefined;
  /** The assistant whose exchange stands beside the transcript now. */
  asideOpen?: string | null | undefined;
  /** The address that puts a work item beside the transcript: where a row of several items leads. */
  cardHref?: ((threadId: string) => string) | undefined;
  /**
   * Where the transcript is drawn: the conversation's own page, the pane beside another page (D141), or the panel of
   * another system's assistant beside a conversation, which holds that assistant's own exchange (D128).
   */
  room?: 'page' | 'pane' | 'aside';
  /**
   * What stands under an answer that prepared a decision (`MessageMeta.prepared`), drawn by the page the decision is
   * made on (Kalender's "Använd tiden", D140); else the row that leads there.
   */
  prepared?: ((prepared: Prepared) => ReactNode) | undefined;
  /** The conversation's own page, where an answer that needs room is drawn (the pane only; D141 rules 6 and 7). */
  conversationHref?: string | undefined;
}) {
  const talk = useConversation();
  const markOf = useObjectMark();
  const marks = useMarks();
  /** A chip above the person's bubble carries its system's glyph (D71, artboard 8). */
  const glyph = (ref: string) => {
    const icon = markOf(ref)?.icon;
    return icon ? <AreaGlyph icon={icon} /> : undefined;
  };
  const { conversation, busy, pending } = talk;
  const transcriptArea = useRef<HTMLDivElement>(null);
  const animatedLayout = useAnimatedLayout({ containerRef: transcriptArea });
  if (!conversation && !pending) return null;
  const pane = room !== 'page';
  const aside = room === 'aside';
  // An answer's headings stand under the panel's own heading in another system's assistant's panel.
  const headingStart = aside ? 3 : 2;
  const wholeHref = conversationHref ?? (conversation ? `/conversations/${conversation.id}` : undefined);
  // What was said in the panel beside the conversation is drawn there (`aside`): the transcript is Clew's.
  const everything = conversation?.messages ?? [];
  const messages = aside ? everything : everything.filter(m => !isSide(m));
  // An assistant the person turned to in the panel without Clew sending a question on has no card in the transcript:
  // one line stands where it first was asked, so the transcript shows that the exchange exists when it is read later.
  const joined = new Map<number, NonNullable<NonNullable<ThreadMessage['meta']>['handed']>[]>();
  (aside ? [] : everything).forEach((m, at) => {
    const handed = m.role === 'user' ? m.meta?.handed : undefined;
    if (!handed?.side) return;
    if (everything.slice(0, at).some(x => x.meta?.handed?.side && x.meta.handed.assistant === handed.assistant)) return;
    // Its answer in the transcript already leads to the panel and counts what was asked there, a consulted one too.
    if (
      everything.some(
        x =>
          !isSide(x) &&
          (answeredBy(x)?.assistant === handed.assistant ||
            x.meta?.consulted?.some(c => !c.failed && c.assistant === handed.assistant)),
      )
    )
      return;
    const before = everything.slice(0, at).filter(x => !isSide(x)).length;
    joined.set(before, [...(joined.get(before) ?? []), handed]);
  });
  const joinedLines = (i: number) =>
    (joined.get(i) ?? []).map(h => (
      <ChatSystemMessage key={`joined-${h.assistant}`}>
        <HStack gap={2} vAlign="center" hAlign="center" wrap="wrap">
          <AreaChip ordinal={marks.system(connectorOf(h.assistant))?.ordinal ?? null} label={h.source} />
          <Text weight="semibold" color="primary">{`Du frågade ${h.name} i sidofältet`}</Text>
          {asideHref && asideOpen !== h.assistant && (
            <Button size="sm" variant="ghost" label="Visa" href={asideHref(h.assistant)} />
          )}
        </HStack>
      </ChatSystemMessage>
    ));
  // Rows are keyed by position, so the pending question and answer become the written ones in place: the log (aria-busy
  // while the answer is written) speaks the answer once, and never the question twice (D36, 4.1.3).
  const n = messages.length;
  // Each answer's card (`answerCard`): the latest answer's open and read, an older one's folded in its place, read when
  // the person unfolds it, so a long conversation opened again reads one view.
  const isLatest = (i: number) => i === n - 1 && !pending;
  // The thing the conversation is about is named in the header and stands beside it: its chip is not repeated above
  // every question.
  const tokens = (chips: { ref: string; label: string }[] | undefined) =>
    (chips ?? []).filter(c => !about?.some(a => a.ref === c.ref));
  // A draft is replaced by a newer draft of the same action on the same item further down (D112 item 8).
  const replaced = (i: number, draft: ActionDraftRef) =>
    messages
      .slice(i + 1)
      .some(
        m =>
          isActionDraft(m.meta?.draft) &&
          m.meta!.draft!.threadId === draft.threadId &&
          m.meta!.draft!.actionId === draft.actionId,
      );
  // So is a draft of the same action about the same record (D137).
  const recordReplaced = (i: number, draft: RecordDraft) =>
    messages.slice(i + 1).some(m => !!m.meta?.recordDraft && sameDraft(m.meta.recordDraft, draft));
  // What the question pointed at, and the files the person handed in with it (D176 item 5), one quiet token each.
  const chipRow = (chips: { ref: string; label: string }[] | undefined, files: MaterialRef[] = []) =>
    tokens(chips).length + files.length > 0 && (
      <HStack gap={1} wrap="wrap">
        {tokens(chips).map(c => (
          <Token key={c.ref} size="sm" label={c.label} icon={glyph(c.ref)} />
        ))}
        {files.map(f => (
          // The icon at Astryx's own small size: a bare one grows to the row's width and leaves the name no room.
          <Token
            key={f.ref}
            size="sm"
            label={f.name}
            icon={<Icon icon={DocumentTextIcon} color="secondary" size="sm" />}
          />
        ))}
      </HStack>
    );
  const filesOf = (m: ThreadMessage) => (m.meta?.material?.items ?? []).filter(i => i.kind === 'file');
  // The first question of the conversation says whom it is about; every later one is under it.
  const firstAsked = messages.findIndex(m => m.role === 'user');
  const isFirst = (key: string) => key === `turn-${firstAsked === -1 ? n : firstAsked}`;
  /** The person's question: its tokens, the words, when, whom it is about, and where it went when not to Clew. */
  const question = (
    key: string,
    body: string,
    at: string,
    chips: { ref: string; label: string }[] | undefined,
    sent?: string,
    files?: MaterialRef[],
  ) => {
    const footer = [isFirst(key) ? firstLine : undefined, sent].filter(Boolean).join(DOT);
    return (
      <ChatMessage key={key} sender="user" name={<VisuallyHidden>Du</VisuallyHidden>}>
        {chipRow(chips, files)}
        <ChatMessageBubble
          variant="filled"
          metadata={
            <ChatMessageMetadata
              timestamp={<Timestamp value={at} format="time" hasTooltip={false} />}
              {...(footer ? { footer } : {})}
            />
          }
        >
          {body}
        </ChatMessageBubble>
      </ChatMessage>
    );
  };
  /** Clew's name over its own turn; the other system's failure to answer is said in Clew's words, never under its name. */
  const clewName = (m?: ThreadMessage) =>
    m?.meta?.handover?.failed ? <NotAnswered name={m.meta.handover.name} /> : CLEW;
  // The way on with another system's assistant under its answer, on the conversation's page only (D128 item 3).
  const way: AsideWay | undefined = asideHref && {
    href: asideHref,
    open: asideOpen,
    asked: assistant => sideCount(everything, assistant),
  };
  /** Another system's assistant over its own answer: its mark, its name and its system's; in its panel, its name unseen. */
  const otherName = (who: { assistant: string; name: string; source: string }) =>
    aside ? (
      <VisuallyHidden>{who.name}</VisuallyHidden>
    ) : (
      <AssistantName assistant={who.assistant} name={who.name} source={who.source} />
    );
  const otherMark = (name: string) => (aside ? undefined : <AssistantMark name={name} />);
  const written = (m: ThreadMessage, i: number) => {
    if (m.role === 'user') {
      const handed = m.meta?.handed;
      // In the panel a question says only that Clew sent it on from the conversation; one asked there says nothing.
      const sent = aside ? (handed?.side ? undefined : FROM_CONVERSATION) : handed ? sentWords(handed) : undefined;
      return question(`turn-${i}`, m.body, m.createdAt, m.meta?.chips, sent, filesOf(m));
    }
    const other = answeredBy(m);
    if (other)
      return (
        <OtherAnswer
          key={`turn-${i}`}
          answer={{ ...other, body: m.body }}
          at={m.createdAt}
          aside={aside}
          headingStart={headingStart}
          way={way}
        />
      );
    // Clew's assistant consulted and added nothing of its own, and read nothing: the consulted answers above are the turn.
    if (!drawsOwn(m)) return null;
    return (
      <ChatMessage key={`turn-${i}`} sender="assistant" name={clewName(m)}>
        <AssistantTurn
          message={m}
          room={room}
          headingStart={headingStart}
          latest={isLatest(i)}
          replaced={isActionDraft(m.meta?.draft) && replaced(i, m.meta!.draft as ActionDraftRef)}
          recordReplaced={!!m.meta?.recordDraft && recordReplaced(i, m.meta.recordDraft)}
          renderCard={renderCard}
          cardHref={cardHref}
          prepared={prepared}
          wholeHref={wholeHref}
          viewHref={viewHref}
          onOpenView={onOpenView}
          animatedLayout={animatedLayout}
        />
      </ChatMessage>
    );
  };
  return (
    <VStack gap={3} ref={transcriptArea}>
      <ChatMessageList density={pane ? 'compact' : 'balanced'} align="bottom" isStreaming={busy}>
        {[
          ...messages.flatMap((m, i) => {
            // Clew suggested the assistant and the person chose it (D126 item 6): the question stands once, says it was
            // sent on, and one line under it takes the suggestion's place. Anywhere else the person turned to another
            // system's assistant, or back to Clew, the transcript says so once, above the question (D125 item 5).
            const routed = !aside && m.role === 'user' && m.meta?.handed?.routed ? m.meta.handed : null;
            const line = aside || routed ? undefined : (switchLine(messages, i) ?? handedBackLine(m));
            // What Clew's assistant consulted other systems' assistants for in this turn stands above its own words
            // (D177 item 9); in an assistant's own panel that answer is the panel's message (`sideMessages`).
            const consulted = !aside && m.role === 'assistant' ? (m.meta?.consulted ?? []) : [];
            return [
              ...joinedLines(i),
              ...(line ? [<TurnLine key={`switch-${i}`} line={line} />] : []),
              ...(consulted.length
                ? [
                    <ConsultedAnswers
                      key={`consulted-${i}`}
                      consulted={consulted}
                      at={m.createdAt}
                      headingStart={headingStart}
                      way={way}
                    />,
                  ]
                : []),
              written(m, i),
              ...(routed ? [<SuggestedLine key={`suggested-${i}`} name={routed.name} source={routed.source} />] : []),
            ];
          }),
          ...joinedLines(n),
          // The question on its way (D36): drawn at once as the person sent it, the answer under it pending: its place
          // held until something is known, the capabilities it reads as calls with their status, then the text.
          ...(pending
            ? [
                ...(!aside && !pending.suggested && pendingSwitch(messages, pending)
                  ? [<TurnLine key={`switch-${n}`} line={pendingSwitch(messages, pending)!} />]
                  : []),
                question(
                  `turn-${n}`,
                  pending.text,
                  pending.at,
                  pending.chips,
                  !aside && pending.handed ? sentWords({ ...pending.handed, routed: pending.suggested }) : undefined,
                  pending.handedIn,
                ),
                ...(pending.handed && pending.suggested
                  ? [<SuggestedLine key={`suggested-${n}`} name={pending.handed.name} source={pending.handed.source} />]
                  : []),
                // Where the written turn's consulted answers will stand (`consulted-<i>` of the answer's index), so each
                // grows and settles in its place and the log speaks it once (D36, D177 item 9).
                ...(!aside && pending.consulted?.length
                  ? [
                      <ConsultedAnswers
                        key={`consulted-${n + 1}`}
                        consulted={pending.consulted}
                        onWay
                        headingStart={headingStart}
                      />,
                    ]
                  : []),
                pending.offer ? (
                  <ChatMessage key={`turn-${n + 1}`} sender="assistant" name={CLEW}>
                    {/* Clew asks before anything leaves it (D125 item 11): the question stays as written above, and
                        the person says where it goes. */}
                    <ChatMessageBubble variant="ghost" width="100%">
                      <HandoverOffer offer={pending.offer} held={pending.held} isDisabled={busy} />
                    </ChatMessageBubble>
                  </ChatMessage>
                ) : (
                  <ChatMessage
                    key={`turn-${n + 1}`}
                    sender="assistant"
                    avatar={pending.handed ? otherMark(pending.handed.name) : undefined}
                    name={
                      pending.handed
                        ? otherName({
                            assistant: pending.handed.id,
                            name: pending.handed.name,
                            source: pending.handed.source,
                          })
                        : CLEW
                    }
                  >
                    <AssistantTurn pending={pending} headingStart={headingStart} />
                  </ChatMessage>
                ),
              ]
            : []),
        ]}
        <AfterTheTurns room={room} wholeHref={wholeHref} />
      </ChatMessageList>
      {/* No suggested follow-up questions under an answer (D126 rule 8; the product owner, 2026-11-16: they add no
          value). What the server suggests is not drawn. */}
    </VStack>
  );
}
