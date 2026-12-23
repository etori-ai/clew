import { useQuery } from '@tanstack/react-query';
import type { AssistantTask, SessionUser, StandingTask } from '@clew/contracts';
import { BoardCard, EmptyState, Link, List, SECTION_GAP, VStack } from '@clew/ui';
import { assistantOwnQuery } from '../queries';
import { usePageTitle } from '../page-title';
import { MIN_AI_PAGES } from '../min-ai-address';
import { itemPageHref } from '../work-items';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import {
  TASK_RUNNING,
  TASK_WAITING,
  comesWords,
  isTaskRunning,
  isTaskWaiting,
  lastRunWords,
  setOffWords,
  taskSetOff,
} from '../components/conversation/acts-state';
import { MinAiFrame, MinAiLine, OwnRow, ReadFailed, useRemoveOwn } from './min-ai-parts';

const TASKS_HEADING = 'min-ai-uppdrag';
const REMINDERS_HEADING = 'min-ai-paminnelser';
const NO_TASKS: StandingTask[] = [];
const NO_REMINDERS: AssistantTask[] = [];

/**
 * When a standing task last ran, and how: with its work item as the way to what it answered, while the item exists
 * (underlined, since only its colour would tell it from the lines beside it, 1.4.1).
 */
function LastRun({ last }: { last: NonNullable<StandingTask['last']> }) {
  const words = lastRunWords(last);
  return last.thread ? (
    <Link href={itemPageHref(last.thread, MIN_AI_PAGES.tasks)} type="inherit" hasUnderline>
      {words}
    </Link>
  ) : (
    words
  );
}

/**
 * Uppdrag (D176 items 9 and 10), a page of Min AI: what the assistant does later for the person, from their own data
 * (`GET /api/assistant/own`). Two lists, each a card with its heading and how many it holds: their standing tasks, each
 * with when it is set off (a time, or something new from a system), that it waits for them to be here, and when it last
 * ran and how, with the work item it left; and their reminders, each with when it comes. Each row's "Ta bort" takes it
 * away at once (`useRemoveOwn`). An empty list says what the thing is and how one comes to be, since the people who use
 * this are not used to an assistant; nothing writes a question for them.
 */
export function MinAiTasksPage({ user, admin }: { user: SessionUser; admin: boolean }) {
  usePageTitle('Uppdrag · Min AI');
  const own = useQuery(assistantOwnQuery);
  const tasks = own.data?.tasks ?? NO_TASKS;
  const reminders = own.data?.reminders ?? NO_REMINDERS;
  const removeTask = useRemoveOwn(
    tasks.map(t => t.id),
    TASKS_HEADING,
  );
  const removeReminder = useRemoveOwn(
    reminders.map(r => r.id),
    REMINDERS_HEADING,
  );
  return (
    <MinAiFrame user={user} admin={admin} page="tasks" ask={{ none: 'assistant' }} label="Uppdrag">
      <AsyncContent
        pending={own.isPending}
        fallback={<ContentSkeleton label="Hämtar dina uppdrag …" rows={3} heading={false} />}
      >
        {own.isError && !own.data ? (
          <ReadFailed
            error={own.error}
            fallback="Uppdragen kunde inte hämtas just nu."
            retry={() => void own.refetch()}
          />
        ) : (
          <VStack gap={SECTION_GAP}>
            <MinAiLine>
              Det här gör Fråga AI åt dig senare. Ett uppdrag görs när du är inne i Clew, och svaret kommer till Att
              göra.
            </MinAiLine>
            <BoardCard id={TASKS_HEADING} title="Uppdrag" count={tasks.length} countLabel="uppdrag" list>
              {tasks.length === 0 ? (
                <EmptyState
                  isCompact
                  headingLevel={3}
                  title="Inga uppdrag"
                  description="Be Fråga AI göra något åt dig vid en viss tid, eller när något nytt kommer från ett system. Då står uppdraget här."
                />
              ) : (
                <List hasDividers aria-label="Uppdrag">
                  {tasks.map(t => (
                    <OwnRow
                      key={t.id}
                      own={{ kind: 'task', id: t.id }}
                      text={t.text}
                      lines={[
                        setOffWords(taskSetOff(t)),
                        isTaskWaiting(t) ? TASK_WAITING : isTaskRunning(t) ? TASK_RUNNING : null,
                        t.last ? <LastRun last={t.last} /> : null,
                      ]}
                      removal={removeTask}
                    />
                  ))}
                </List>
              )}
            </BoardCard>
            <BoardCard
              id={REMINDERS_HEADING}
              title="Påminnelser"
              count={reminders.length}
              countLabel="påminnelser"
              list
            >
              {reminders.length === 0 ? (
                <EmptyState
                  isCompact
                  headingLevel={3}
                  title="Inga påminnelser"
                  description="Be Fråga AI påminna dig om något vid en viss tid. Påminnelsen kommer till Att göra."
                />
              ) : (
                <List hasDividers aria-label="Påminnelser">
                  {reminders.map(r => (
                    <OwnRow
                      key={r.id}
                      own={{ kind: 'reminder', id: r.id }}
                      text={r.text}
                      lines={[comesWords(r)]}
                      removal={removeReminder}
                    />
                  ))}
                </List>
              )}
            </BoardCard>
          </VStack>
        )}
      </AsyncContent>
    </MinAiFrame>
  );
}
