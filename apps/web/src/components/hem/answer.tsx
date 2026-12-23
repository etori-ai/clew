import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Thread, ThreadMessage, ViewRef } from '@clew/contracts';
import {
  Button,
  Card,
  ChatMessage,
  ChatMessageList,
  Collapsible,
  Heading,
  HStack,
  Stack,
  StackItem,
  Text,
  UntrustedMarkdown,
  VisuallyHidden,
  VStack,
  useAnimatedLayout,
  type AnimatedLayout,
} from '@clew/ui';
import { areasQuery, threadQuery } from '../../queries';
import { answerEyebrow, leadsToFollowUp, namedItems, newestExchange, previousExchange } from '../../start-answer';
import { declaredPage, viewPageHref } from '../../view-address';
import { titled, useConversation } from '../conversation/conversation-context';
import {
  AfterTheTurns,
  AssistantAnswer,
  AssistantTurn,
  ConsultedAnswers,
  WITHHELD_ANSWER,
  citationSources,
  drawsOwn,
  keepLines,
} from '../conversation/conversation';
import { AssistantMark } from '../shell/page-frame';

/** The card's heading, which names the card as a region. */
const TITLE_ID = 'answer-title';
/** Hem's address, the way back from a view the answer leads to (D116). */
const HEM = '/';

/** A work item the answer names, from Hem's own list when it is there, else read as every screen reads it (D33). */
function NamedItem({
  id,
  listed,
  row,
}: {
  id: string;
  listed: Thread | undefined;
  row: (thread: Thread) => ReactNode;
}) {
  const read = useQuery({ ...threadQuery(id), enabled: !listed });
  const thread = listed ?? read.data;
  return thread ? <VStack role="listitem">{row(thread)}</VStack> : null;
}

/**
 * The question the card on Hem stands for: the one on its way, else the conversation's newest, while the conversation
 * is answered in place (`AskFrom.inPlace`); null while no card stands.
 */
function useStanding() {
  const talk = useConversation();
  const { conversation, pending, inPlace } = talk;
  const exchange = useMemo(() => (conversation ? newestExchange(conversation.messages) : null), [conversation]);
  const question = inPlace ? (pending?.text ?? exchange?.question.body ?? null) : null;
  return { talk, exchange, question: question || null };
}

/**
 * Whether the answer card stands on Hem: while it does, it takes the place of Hem's line under the greeting and the line
 * is at its foot (`HemAnswer`'s `foot`), so the page has one field at any time.
 */
export function useAnswerStands(): boolean {
  return useStanding().question !== null;
}

/**
 * The exchange right before the newest one, folded over the newest question (the product owner's plan of 2026-12-18,
 * step 2): Astryx's Collapsible in the composition an older answer's card has in the conversation (`FoldedCard`), its
 * line saying the question. The person alone opens it, and nothing in it is live: the answer's words with the sources
 * they cite, and another system's assistant's words on their own surface. A draft, a prepared start, a confirmation and
 * a read are the conversation's, which "Öppna i Min AI" opens; here they would offer again what may have been settled.
 */
function EarlierExchange({
  question,
  answer,
  animatedLayout,
}: {
  question: ThreadMessage;
  answer: ThreadMessage;
  animatedLayout: AnimatedLayout;
}) {
  const [open, setOpen] = useState(false);
  const sources = answer.meta?.sources ?? [];
  const other = answer.meta?.handover && !answer.meta.handover.failed ? answer.meta.handover : null;
  // What other systems' assistants answered when Clew's assistant asked them in the turn (D177 item 9).
  const consulted = (answer.meta?.consulted ?? []).filter(c => !c.failed);
  const others = other ? [{ ...other, body: answer.body }] : consulted;
  return (
    <Card padding={3}>
      <Collapsible
        isOpen={open}
        onOpenChange={setOpen}
        chevronPosition="start"
        animatedLayout={animatedLayout}
        trigger={
          <>
            <Text weight="semibold">{titled(question.body)}</Text>
            <Text type="supporting">{' · Förra frågan'}</Text>
          </>
        }
      >
        {open && (
          <VStack gap={3}>
            {answer.meta?.withheld === 'about' ? (
              <Text as="p" type="supporting">
                {WITHHELD_ANSWER}
              </Text>
            ) : (
              <>
                {others.map((o, i) => (
                  <VStack key={i} gap={2}>
                    <Text type="supporting">{`Svar från ${o.name} i ${o.source}`}</Text>
                    <AssistantAnswer handover={{ ...o, link: undefined }}>
                      <UntrustedMarkdown headingLevelStart={2}>{keepLines(o.body)}</UntrustedMarkdown>
                    </AssistantAnswer>
                  </VStack>
                ))}
                {!other && answer.body.trim() && (
                  <UntrustedMarkdown
                    headingLevelStart={2}
                    {...(sources.length ? { sources: citationSources(sources), citationStyle: 'number' as const } : {})}
                  >
                    {answer.body}
                  </UntrustedMarkdown>
                )}
              </>
            )}
          </VStack>
        )}
      </Collapsible>
    </Card>
  );
}

/**
 * The answer on Hem (D138 items 2 and 9, board Start variant b, and the direction the product owner approved on
 * 2026-12-18, review `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`, board Svar variant a):
 * while it stands, one card takes the place of Hem's line under the greeting, with the board below it, and the line is
 * at the card's foot (`foot`), where it asks the follow-up. A question asked on the line is answered here and nothing
 * navigates (`AskFrom.inPlace`). The card shows the conversation's newest exchange: "Svar" in the line over the
 * question, the question as its heading, the answer, the work items the answer names as the rows "Behöver dig" has
 * (`row`, the board's own), "Öppna i Min AI" and "Stäng", and at its foot the line and "Ny fråga". After a follow-up
 * the exchange right before stands folded over the question (`EarlierExchange`); every earlier one is in the
 * conversation, which "Öppna i Min AI" opens on its page whole and which is found in Min AI as any other.
 *
 * A long answer pushes the line below the window's edge. Astryx docks a composer against the window alone (`ChatLayout`,
 * the `ai-chat` template), and the page frame's foot sticks there too, over the board under the card, so the line stays
 * where it is and "Till följdfrågan" beside the card's other buttons moves the focus to that same field, where the
 * answer holds what makes a card long (`leadsToFollowUp`; plan step 6).
 *
 * The answer is drawn with the transcript's own parts in the room of the card (`AssistantTurn`, `AfterTheTurns`, room
 * `card`), so it reads as it does in a conversation: while it is on its way the reads as calls with their status and
 * time and the answer's place held, then its text as it is written; once written, its words with the sources it cites as
 * numbered citations, a prepared decision's row, an action it filled in as the row "Ifyllt åt dig" with "Granska och
 * skicka", a tool's start it prepared as the row whose name opens the tool (D176 item 3), the work items it names, and
 * under them what it rests on, under "Underlag" (the product owner, 2026-12-18): the view the turn recorded open in a
 * fold, read as the person, with the way to its own page; every other read a row that names it, its system and its
 * count, or that it could not be read; what it did with the working material; and the sources it cites. Then the week a
 * proposal answer drew, whole, Clew's own actions to confirm and what was done. The card is the answer's frame, so the
 * parts stand without the transcript's bubbles (`bare`), and a fold that opens or closes glides the card's foot after it
 * (`useAnimatedLayout`).
 *
 * The answer stands in a chat log, as in the transcript, one message from the question's sending to its written answer,
 * so a screen reader hears it once, when it is written (4.1.3). "Stäng" takes the card away and leaves the conversation
 * where it is; a turn still running is stopped and its question goes back in the line, as closing a conversation does.
 * "Ny fråga", once the answer is written, takes the card away with the line emptied, so the next question starts a new
 * conversation. Either way the line comes back under the greeting, and the page that moved it gives it the focus
 * (2.4.3, `StartPage`). "Öppna i Min AI" waits for the answer, as the pane's does: the conversation has no page before
 * the answer has come back.
 */
export function HemAnswer({
  threads,
  row,
  foot,
  onFollowUp,
  stacked,
}: {
  /** Hem's work items, so a row the answer names is the row already read. */
  threads: readonly Thread[];
  /** A work item as a row of "Behöver dig". */
  row: (thread: Thread) => ReactNode;
  /** Under the answer, inside the card: Hem's line, where the follow-up is asked. */
  foot?: ReactNode;
  /**
   * Gives the line at the card's foot the focus: the page owns the field. "Uppdatera svaret" does it too, since its button
   * leaves with the answer while the new one is on its way.
   */
  onFollowUp: () => void;
  /** On a phone: the card's buttons stand on a line of their own under its heading. */
  stacked: boolean;
}) {
  const { talk, exchange, question } = useStanding();
  const { conversation, pending, latest, busy } = talk;
  const views = useQuery(areasQuery).data?.views;
  // A read's fold under "Underlag" glides what follows it in the card, its foot with the line included.
  const area = useRef<HTMLDivElement>(null);
  const animatedLayout = useAnimatedLayout({ containerRef: area });
  if (!question) return null;
  const answer = pending ? null : (exchange?.answer ?? null);
  // A proposal answer names the item it made in the turn's response only (`forslag`): the newest answer's, when it is.
  const proposals =
    answer && latest?.conversationId === conversation?.id && latest?.thread.messages.at(-1)?.id === answer.id
      ? latest.forslag?.threadId
      : undefined;
  const items = answer ? namedItems(answer.meta, proposals) : [];
  const earlier = conversation ? previousExchange(conversation.messages, !!pending) : null;
  const whole = conversation ? `/conversations/${conversation.id}` : undefined;
  // A view the answer names leads to its own page, with Hem as the way back, as Hem's own views do (D126 rule 1).
  const viewHref = (v: ViewRef) => declaredPage(views, v.capability, v.input) ?? viewPageHref(v, HEM);
  // The card leaves with its buttons; the line comes back under the greeting and `StartPage` gives it the focus.
  const close = () => talk.closeInPlace();
  // A new question, not a follow-up: the card goes with what was written at its foot, and the next question asked on
  // the line starts a conversation of its own.
  const anew = () => {
    talk.closeInPlace();
    talk.setValue('');
  };
  // The chat log insets its message by 12 px at the sides and 8 px over and under, so the card's inset of 24 px is split:
  // 12 px the card's, 12 px more the header's and the stack's, and the heading and the answer start on one line, as drawn.
  return (
    <Card padding={3}>
      <VStack gap={3} paddingBlockStart={3} paddingBlockEnd={3} as="section" aria-labelledby={TITLE_ID} ref={area}>
        {earlier && (
          <VStack paddingInline={3}>
            <EarlierExchange
              key={earlier.question.id}
              question={earlier.question}
              answer={earlier.answer}
              animatedLayout={animatedLayout}
            />
          </VStack>
        )}
        <Stack
          {...(stacked
            ? { direction: 'vertical' as const }
            : { direction: 'horizontal' as const, justify: 'between' as const, vAlign: 'center' as const })}
          gap={3}
          wrap={stacked ? 'nowrap' : 'wrap'}
          paddingInline={3}
        >
          <HStack gap={3} vAlign="center">
            {/* Its natural size, so a question that wraps at 320 px never squeezes the round mark (1.4.10). */}
            <StackItem>
              <AssistantMark />
            </StackItem>
            <StackItem size="fill">
              <VStack gap={0}>
                <Text type="eyebrow">{answerEyebrow(answer)}</Text>
                <Heading level={2} id={TITLE_ID}>
                  {titled(question)}
                </Heading>
              </VStack>
            </StackItem>
          </HStack>
          <HStack gap={2} vAlign="center" wrap="wrap">
            {!pending && whole && <Button size="sm" variant="secondary" label="Öppna i Min AI" href={whole} />}
            {leadsToFollowUp(answer, items.length) && (
              <Button size="sm" variant="ghost" label="Till följdfrågan" onClick={onFollowUp} />
            )}
            <Button size="sm" variant="ghost" label="Stäng" onClick={close} />
          </HStack>
        </Stack>
        {/* One message in the log, the same element from the question's sending to its written answer, so the answer
            on its way becomes the written one in place and the log speaks it once (D36). Another system's assistant
            that Clew's assistant consulted answers above it as its own message, as in the transcript (D177 item 9). */}
        <ChatMessageList density="compact" align="top" isStreaming={busy}>
          <ConsultedAnswers
            consulted={(pending ? pending.consulted : answer?.meta?.consulted) ?? []}
            onWay={!!pending}
            at={answer?.createdAt}
            headingStart={3}
          />
          {/* A turn that consulted, added nothing of its own and read nothing has no message of Clew's: no empty one. */}
          {(pending || !answer || drawsOwn(answer)) && (
            <ChatMessage sender="assistant" name={<VisuallyHidden>Assistenten</VisuallyHidden>}>
              {/* The message's own content is as wide as what it holds; the answer's place takes the card's width. */}
              <VStack gap={4} width="100%">
                <AssistantTurn
                  pending={pending}
                  message={answer}
                  room="card"
                  bare
                  headingStart={3}
                  latest
                  items={
                    items.length > 0 ? (
                      <VStack gap={2} role="list" aria-label="Ärenden i svaret">
                        {items.map(id => (
                          <NamedItem key={id} id={id} listed={threads.find(t => t.id === id)} row={row} />
                        ))}
                      </VStack>
                    ) : null
                  }
                  wholeHref={whole}
                  viewHref={viewHref}
                  onRefresh={onFollowUp}
                  animatedLayout={animatedLayout}
                />
              </VStack>
            </ChatMessage>
          )}
          <AfterTheTurns room="card" bare headingStart={3} wholeHref={whole} />
        </ChatMessageList>
        {/* The line at the card's foot, where the follow-up is asked, and under it "Ny fråga" once the answer is written. */}
        <VStack gap={2} paddingInline={3}>
          {foot}
          {!pending && (
            <HStack>
              <Button size="sm" variant="ghost" label="Ny fråga" onClick={anew} />
            </HStack>
          )}
        </VStack>
      </VStack>
    </Card>
  );
}
