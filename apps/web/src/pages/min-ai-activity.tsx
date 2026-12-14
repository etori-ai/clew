import { Mandates } from '../components/mandates';
import { useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { AssistantActivity, SessionUser } from '@clew/contracts';
import {
  BoardCard,
  Button,
  EmptyState,
  HStack,
  Link,
  List,
  ListItem,
  SECTION_GAP,
  Text,
  VStack,
  useAnnounce,
} from '@clew/ui';
import { assistantActivityQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { MIN_AI_PAGES } from '../min-ai-address';
import { itemPageHref } from '../work-items';
import { whenWord } from '../when-word';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import { activityWords } from '../components/conversation/acts-state';
import { MinAiFrame, MinAiLine, ReadFailed } from './min-ai-parts';

const EMPTY: AssistantActivity[] = [];
/** How many rows a press of "Visa fler" added, as it is said aloud. */
const addedWords = (n: number) => (n === 1 ? '1 händelse till visas.' : `${n} händelser till visas.`);

/**
 * One thing the assistant did: what it did as one phrase, then the reminder's, note's or task's text while the person
 * still has it, the work item it brought or acted on by its title, the conversation it happened in, and when. The row's
 * words, the phrase with them, take the focus from a script (`words`), never Tab, when "Visa fler" is gone with the last
 * page.
 */
function ActivityRow({ item, words }: { item: AssistantActivity; words: (el: HTMLDivElement | null) => void }) {
  return (
    <ListItem
      itemKey={item.id}
      align="start"
      label={
        <VStack gap={0.5} ref={words} tabIndex={-1}>
          <Text>{activityWords(item)}</Text>
          {item.text && <Text type="supporting">{item.text}</Text>}
          {item.thread && (
            <Text type="supporting">
              <Link href={itemPageHref(item.thread.id, MIN_AI_PAGES.activity)} type="inherit" hasUnderline>
                {item.thread.title}
              </Link>
            </Text>
          )}
          {item.conversation && (
            <Text type="supporting">
              <Link href={`/conversations/${encodeURIComponent(item.conversation)}`} type="inherit" hasUnderline>
                Samtalet
              </Link>
            </Text>
          )}
          <Text type="supporting" hasTabularNumbers>
            {whenWord(item.at)}
          </Text>
        </VStack>
      }
    />
  );
}

/**
 * Aktivitet (D176 items 8 to 10), a page of Min AI: what the assistant did for the person without their press
 * (`GET /api/assistant/activity`), the newest first, a page of the server's at a time. Each row says what it did in one
 * phrase, with the work item as its title's link and the conversation where there is one; an action of a connected
 * system is taken back from its work item, which the line under the tabs says once. "Visa fler" reads the next page
 * while there is one and says how many rows it added; the focus stays on it, and goes to the first row it added once
 * there is no page after.
 */
export function MinAiActivityPage({ user, admin }: { user: SessionUser; admin: boolean }) {
  usePageTitle('Aktivitet · Min AI');
  const announce = useAnnounce();
  const read = useInfiniteQuery(assistantActivityQuery);
  const items = read.data?.pages.flatMap(p => p.items) ?? EMPTY;
  const rows = useRef(new Map<string, HTMLDivElement>());
  const [moreFailed, setMoreFailed] = useState<unknown>(null);
  const more = async () => {
    const before = items.length;
    setMoreFailed(null);
    const after = await read.fetchNextPage();
    if (after.isFetchNextPageError) {
      setMoreFailed(after.error);
      return;
    }
    const all = after.data?.pages.flatMap(p => p.items) ?? EMPTY;
    announce(addedWords(all.length - before));
    // The button goes with the last page: the focus goes to the first row it added, where the reading goes on.
    const first = all[before];
    if (!after.hasNextPage && first) requestAnimationFrame(() => rows.current.get(first.id)?.focus());
  };
  const words = (id: string) => (el: HTMLDivElement | null) => {
    if (el) rows.current.set(id, el);
    else rows.current.delete(id);
  };
  return (
    <MinAiFrame user={user} admin={admin} page="activity" ask={{ none: 'assistant' }} label="Aktivitet">
      <VStack gap={SECTION_GAP}>
        <Mandates />
        <AsyncContent
          pending={read.isPending}
          fallback={<ContentSkeleton label="Hämtar det Fråga AI har gjort …" rows={4} heading={false} />}
        >
          {read.isError && !read.data ? (
            <ReadFailed
              error={read.error}
              fallback="Aktiviteten kunde inte hämtas just nu."
              retry={() => void read.refetch()}
            />
          ) : (
            <VStack gap={SECTION_GAP}>
              <MinAiLine>
                Det här har Fråga AI gjort åt dig utan att du tryckte på något. Ångra görs i ärendet.
              </MinAiLine>
              <BoardCard id="min-ai-aktivitet" title="Händelser" list>
                {items.length === 0 ? (
                  <EmptyState
                    isCompact
                    headingLevel={3}
                    title="Inget här än"
                    description="När Fråga AI gör något åt dig utan att du trycker, till exempel lämnar en påminnelse, står det här."
                  />
                ) : (
                  <List hasDividers aria-label="Händelser">
                    {items.map(item => (
                      <ActivityRow key={item.id} item={item} words={words(item.id)} />
                    ))}
                  </List>
                )}
              </BoardCard>
              {moreFailed !== null && (
                <Text as="p" role="alert">
                  {errorMessage(moreFailed, 'Fler händelser kunde inte hämtas just nu.')}
                </Text>
              )}
              {read.hasNextPage && (
                <HStack hAlign="center">
                  <Button label="Visa fler" variant="secondary" clickAction={more} />
                </HStack>
              )}
            </VStack>
          )}
        </AsyncContent>
      </VStack>
    </MinAiFrame>
  );
}
