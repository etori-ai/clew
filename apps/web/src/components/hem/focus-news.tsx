import type { Thread } from '@clew/contracts';
import { Button, Card, Heading, HStack, Text, VStack } from '@clew/ui';
import { DOT } from '../../dot';
import { executionStatus } from '../../execution-status';
import { receiptAction } from '../../work-items';
import { publishedDay } from './news';

/**
 * The work item Hem lifts as its callout: of what needs the person, in Att göra's order, the first that asks for a read
 * receipt, so with several the most urgent one is lifted and the rest stay rows under "Behöver dig".
 */
export const focusOf = (needsYou: readonly Thread[]): Thread | undefined => needsYou.find(t => !!receiptAction(t));

const swedishDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' });
/** The day a focus news was published, `YYYY-MM-DD` in Swedish time: what the year plan's lift is weighed against (D168). */
export function focusDay(thread: Thread | undefined): string | undefined {
  const at = Date.parse((thread && receiptAction(thread)?.acknowledgement?.publishedAt) ?? '');
  return Number.isNaN(at) ? undefined : swedishDay.format(at);
}

/** Read a focus notice on its item page, where its text, supporting link and receipt are kept together. */
export function FocusNews({ thread, href }: { thread: Thread; href: string }) {
  const action = receiptAction(thread);
  if (!action?.acknowledgement) return null;
  const published = publishedDay(action.acknowledgement.publishedAt);
  const line =
    thread.receipt?.headline ?? executionStatus(thread.execution) ?? `${thread.trigger.source}${DOT}läskvitto krävs`;
  return (
    <VStack gap={2} as="section" aria-labelledby="fokusnyhet">
      {/* The reference's focus news (D130 item 13): a wide card in the assistant's pale blue, a line in small capitals
          saying what it is and when it was published, the headline large, and its buttons. Clew's news carries no
          picture and no lead, so the card holds none. */}
      <Card variant="blue" padding={8}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Text type="eyebrow" color="primary">{`Fokusnyhet${DOT}${published}`}</Text>
            <Heading id="fokusnyhet" level={2} type="display-3">
              {thread.title}
            </Heading>
            <Text>{line}</Text>
          </VStack>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button variant="primary" label="Läs" href={href} />
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}
