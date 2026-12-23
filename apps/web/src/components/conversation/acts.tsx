import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssistantAct, AssistantOwn, Thread } from '@clew/contracts';
import { Button, Card, CompletionFeedback, Link, List, ListItem, Text, VStack, useToast } from '@clew/ui';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { useThreadAction } from '../../mutations';
import { assistantOwnQuery, threadQuery } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { canUndoReceipt } from '../../receipt-state';
import { itemPageHref } from '../../work-items';
import { useMinutesLeft } from '../work/card';
import {
  ACTION_LEAD,
  ACTS_LABEL,
  ITEM_GONE,
  ITEM_UNREADABLE,
  NOTE_LEAD,
  REMOVED_LEAD,
  TASK_LEAD,
  UNDO_FAILED,
  actKey,
  actionWords,
  ownState,
  ownStateWords,
  ownUnreadable,
  reminderWords,
  removedWords,
  setOffWords,
  undoLabel,
  undoName,
  useOwnRemove,
  useRemovedHere,
  wasRemovedHere,
  type ActionAct,
  type OwnAct,
} from './acts-state';

/**
 * The focus after the person's press on a row's button (D176 item 8): a press that takes the button away gives the
 * focus to the row's words, which say what became of it, so it is never lost with the button; a press that leaves the
 * row as it was leaves it on the button. `standing`: whether the row offers its button now.
 */
function useFocusAfterPress(standing: boolean) {
  const words = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || standing) return;
    pressed.current = false;
    words.current?.focus();
  }, [standing]);
  return {
    words,
    /** Before the press's request: the row's words take the focus if its button goes. */
    pressing: () => {
      pressed.current = true;
    },
    /** The press is over and the button stays: nothing takes the focus later, when the row changes by itself. */
    staying: () => {
      pressed.current = false;
    },
  };
}

/**
 * One row of the receipt: what the assistant did (`label`), what it was about and where it stands now, as words the
 * focus can be given to, and the way back while there is one.
 */
function ActRow({
  label,
  lines,
  button,
  words,
}: {
  label: ReactNode;
  lines: (string | null | undefined)[];
  button?: ReactNode;
  words?: RefObject<HTMLDivElement | null>;
}) {
  const said = lines.filter((l): l is string => !!l);
  return (
    <ListItem
      label={label}
      description={
        said.length > 0 || words ? (
          <VStack gap={0.5} {...(words ? { ref: words, tabIndex: -1 } : {})}>
            {said.map((line, i) => (
              <Text key={i} type="supporting">
                {line}
              </Text>
            ))}
          </VStack>
        ) : undefined
      }
      endContent={button}
    />
  );
}

/**
 * A reminder the assistant set, a standing task it took on or a note it wrote (D176 items 8 and 9): when the reminder
 * comes and its text, the task's text and when it is set off, or that the note was saved and its text. While the
 * person's own data still holds it, "Ångra" (a reminder, a task) or "Ta bort" (a note) takes it away at once;
 * afterwards the row says that it is removed, or, for a reminder or a task no longer waiting for another reason (it has
 * come or been done, or was taken away elsewhere), that it no longer waits. The outcome is a toast, as elsewhere.
 */
function OwnRow({ act }: { act: OwnAct }) {
  const client = useQueryClient();
  const toast = useToast();
  const own = useQuery(assistantOwnQuery);
  const removed = useRemovedHere(act.id);
  const remove = useOwnRemove();
  const state = ownState(act, own.data, removed);
  const focus = useFocusAfterPress(state === 'waiting');
  const said = state === 'unknown' && own.isError ? ownUnreadable(act.kind) : ownStateWords(act.kind, state);
  const press = async () => {
    focus.pressing();
    const refused = await remove(act);
    if (refused) {
      toast({ type: 'error', body: refused, uniqueID: `own:${act.id}` });
      // A reminder the server says is gone is read again and drawn as what stands; one that stands keeps the focus.
      if (ownState(act, client.getQueryData<AssistantOwn>(keys.assistantOwn), wasRemovedHere(act.id)) === 'waiting')
        focus.staying();
      return;
    }
    toast({ body: <CompletionFeedback>{removedWords(act.kind)}</CompletionFeedback>, uniqueID: `own:${act.id}` });
  };
  return (
    <ActRow
      label={
        <Text>
          {act.kind === 'reminder' ? reminderWords(act) : act.kind === 'task' ? `${TASK_LEAD} ${act.text}` : NOTE_LEAD}
        </Text>
      }
      lines={act.kind === 'task' ? [setOffWords(act), said] : [act.text, said]}
      words={focus.words}
      button={
        state === 'waiting' ? (
          <Button
            size="sm"
            variant="secondary"
            label={undoLabel(act.kind)}
            aria-label={undoName(act)}
            clickAction={press}
          />
        ) : undefined
      }
    />
  );
}

/**
 * An action of a connected system that the server carried out for the assistant under an administrator's rule (D176
 * item 8): the work item's title as the way to its page, where it stands as its receipt says it or that the source has
 * not answered yet, and "Ångra" exactly while the item's own receipt can be undone, which sends the same undo as the
 * item's own Ångra. An item that cannot be read any more is one line that says so.
 */
function ActionRow({ act }: { act: ActionAct }) {
  const toast = useToast();
  const item = useQuery(threadQuery(act.thread));
  const thread = item.data;
  const minutes = useMinutesLeft(thread?.receipt?.undoUntil ?? null);
  const { run } = useThreadAction();
  const undoable = !!thread && minutes !== null && canUndoReceipt(thread);
  const focus = useFocusAfterPress(undoable);
  if (!thread) {
    if (item.isPending) return null;
    const gone = item.error instanceof ApiError && [403, 404].includes(item.error.status);
    return <ActRow label={<Text>{gone ? ITEM_GONE : ITEM_UNREADABLE}</Text>} lines={[]} />;
  }
  const press = async () => {
    // What the undo answered, or why not: `run` keeps both in its own state, which this press reads only after it.
    const outcome: { next?: Thread; failure?: unknown } = {};
    focus.pressing();
    await run(
      async () => {
        try {
          outcome.next = await api.undoReceipt(thread.id);
          return outcome.next;
        } catch (e) {
          outcome.failure = e;
          throw e;
        }
      },
      { settle: true },
    );
    const { next, failure } = outcome;
    if (!next || canUndoReceipt(next)) focus.staying();
    if (next)
      toast({ body: <CompletionFeedback>{actionWords(next)}</CompletionFeedback>, uniqueID: `act:${thread.id}` });
    else if (failure !== undefined)
      toast({ type: 'error', body: errorMessage(failure, UNDO_FAILED), uniqueID: `act:${thread.id}` });
  };
  return (
    <ActRow
      label={
        <Text>
          {`${ACTION_LEAD} `}
          {/* Underlined: within the sentence the colour alone would not tell the link from the words (1.4.1). */}
          <Link
            href={itemPageHref(thread.id, window.location.pathname + window.location.search)}
            type="inherit"
            hasUnderline
          >
            {thread.title}
          </Link>
        </Text>
      }
      lines={[actionWords(thread)]}
      words={focus.words}
      button={
        undoable ? (
          <Button
            size="sm"
            variant="secondary"
            label="Ångra"
            aria-label={`Ångra: ${thread.title}`}
            clickAction={press}
          />
        ) : undefined
      }
    />
  );
}

/**
 * What the assistant carried out alone in a turn (D176 item 8; `MessageMeta.acts`), under the answer that says it,
 * wherever the answer is drawn: one row per act, in the order it did them, in a list of their own. A reminder, a task
 * or a note it took away again is said with its text and has no button.
 */
export function AnswerActs({ acts }: { acts: readonly AssistantAct[] }) {
  return (
    <Card padding={0}>
      <List hasDividers density="compact" aria-label={ACTS_LABEL}>
        {acts.map((act, at) =>
          act.kind === 'action' ? (
            <ActionRow key={actKey(act, at)} act={act} />
          ) : act.kind === 'removed' ? (
            <ActRow key={actKey(act, at)} label={<Text>{REMOVED_LEAD}</Text>} lines={[act.text]} />
          ) : (
            <OwnRow key={actKey(act, at)} act={act} />
          ),
        )}
      </List>
    </Card>
  );
}
