import type { QueryClient } from '@tanstack/react-query';
import { TALK_PLANNING_TOPIC, type Thread } from '@clew/contracts';
import type { api } from './api';
import { isLoggedQuery } from './logged-reads';
import { keys } from './query-keys';

type ThreadList = Awaited<ReturnType<typeof api.threads>>;

/** The stream's rule: a thread the list knows is replaced in place; a new one goes first, since the list is newest first. */
export const upsertThread = (list: Thread[], thread: Thread): Thread[] =>
  list.some(t => t.id === thread.id) ? list.map(t => (t.id === thread.id ? thread : t)) : [thread, ...list];

/**
 * A preview can be rolled back, so let first loads complete. A confirmed answer replaces even a pending first
 * detail read. If the stream is still loading, restart its active read to get the other cards and source metadata.
 */
async function settleFetches(client: QueryClient, id: string, write: 'preview' | 'confirmed') {
  const list = client.getQueryState(keys.threads);
  const initialList = list?.data === undefined && (list?.fetchStatus === 'fetching' || list?.fetchStatus === 'paused');
  const confirmed = write === 'confirmed';
  await Promise.all(
    [keys.threads, keys.thread(id)].map(queryKey => {
      if (confirmed || client.getQueryData(queryKey) !== undefined)
        return client.cancelQueries({ queryKey, exact: true });
    }),
  );
  if (confirmed && initialList) void client.invalidateQueries({ queryKey: keys.threads, exact: true });
}
const writeThread = (client: QueryClient, thread: Thread) => {
  client.setQueryData(keys.thread(thread.id), thread);
  client.setQueryData<ThreadList>(keys.threads, current =>
    current ? { ...current, threads: upsertThread(current.threads, thread) } : current,
  );
};

/**
 * Everything that draws the person's calendar, read again after a change to it: Kalender's loaded weeks, and a calendar
 * read (`calendar.day`, `calendar.today`, `calendar.week`) wherever it is drawn, beside a conversation or on its own
 * page, so Back from Kalender shows the change there too.
 */
export const invalidateCalendar = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: keys.calendarAll }),
    client.invalidateQueries({
      predicate: q => q.queryKey[0] === keys.viewAll[0] && String(q.queryKey[1]).startsWith('calendar.'),
    }),
  ]);

/**
 * A mutation returned a thread (D33): it is the truth for every screen that shows it. The list and the single-thread entry
 * are written in place; the counts beside them (areas, attention) are re-read; the calendar (`invalidateCalendar`) is
 * re-read only when the thread carries proposals, since nothing else draws in a calendar. A list refetch that left
 * before the mutation is cancelled first, so an older answer cannot land afterwards and put the old thread back.
 */
export async function applyThread(client: QueryClient, thread: Thread): Promise<void> {
  await settleFetches(client, thread.id, 'confirmed');
  writeThread(client, thread);
  void client.invalidateQueries({ queryKey: keys.areas });
  void client.invalidateQueries({ queryKey: keys.attention });
  // Alla samtal is ordered by the latest activity: a conversation that moved is read in its new place (WD-L1).
  if (thread.kind === 'question') void client.invalidateQueries({ queryKey: keys.conversations });
  if (thread.proposals.length > 0) void invalidateCalendar(client);
}

/**
 * The person's action drawn before the server has answered (D64): the predicted thread goes into the list and the
 * single entry the way an answer does, but nothing beside them is re-read, since nothing is known yet. The function
 * returned puts the previous state back after a failed request, and only where the preview still stands: an answer
 * that landed meanwhile is newer and stays. In the list that is decided for this thread's entry alone (WD-L7): another
 * card's answer, a notice's refetch or another preview may have written the list since, and the refused card still
 * goes back to what it was wherever its entry is still the prediction. A prediction keeps the thread's `updatedAt`, so
 * no answer from the server is ever the same object.
 */
export async function previewThread(client: QueryClient, thread: Thread): Promise<() => void> {
  await settleFetches(client, thread.id, 'preview');
  const one = keys.thread(thread.id);
  const before = {
    entry: client.getQueryData<ThreadList>(keys.threads)?.threads.find(t => t.id === thread.id),
    one: client.getQueryData<Thread>(one),
  };
  writeThread(client, thread);
  const predicted = client.getQueryData<ThreadList>(keys.threads)?.threads.find(t => t.id === thread.id);
  const written = client.getQueryData<Thread>(one);
  return () => {
    if (client.getQueryData<Thread>(one) === written) {
      if (before.one) client.setQueryData(one, before.one);
      // Removing an observed first load disconnects its observer and leaves the refused preview on screen.
      else void client.resetQueries({ queryKey: one, exact: true });
    }
    if (!predicted) return;
    client.setQueryData<ThreadList>(keys.threads, current =>
      current && current.threads.find(t => t.id === thread.id) === predicted
        ? {
            ...current,
            threads: before.entry
              ? current.threads.map(t => (t.id === thread.id ? before.entry! : t))
              : current.threads.filter(t => t.id !== thread.id),
          }
        : current,
    );
  };
}

/**
 * The change stream's notices (D46) against the person's own requests (D64). A notice says that something of the
 * person's has a new committed revision; while one of this client's mutations is in flight that is usually the
 * request itself, and a refetch now would draw the committed intermediate state over the preview or the answer. The
 * notice waits until the mutation cache is idle. Versioned documents and review snapshots stay fixed while open;
 * a changed work-item revision opens a new preview key, and a read the server logs (D121 item 5) stays what it was
 * read as. Policy changes still clear the entire protected tree.
 *
 * The stream reconnects every time the tab becomes visible, and a new connection always starts by saying the current
 * revision. A revision this tab has already seen is therefore no notice: the first one is what the page's own first
 * reads answered, and the same one again means nothing was committed while the tab was away.
 */
export function changeNotices(client: QueryClient): { arrived(revision?: string): void; stop(): void } {
  let held = false,
    seen: string | undefined;
  // A read the server logs (`logged-reads.ts`) is read again only when the reader asks, never because of a notice; nor
  // is a tool's page (D179): its form is what the person fills in, and its document is a run's, gone when released.
  const refresh = () =>
    client.invalidateQueries({
      predicate: q =>
        q.queryKey[0] !== 'document' && q.queryKey[0] !== 'preview' && q.queryKey[0] !== 'tool' && !isLoggedQuery(q),
    });
  const flush = () => {
    if (!held || client.isMutating()) return;
    held = false;
    void refresh();
  };
  const unsubscribe = client.getMutationCache().subscribe(flush);
  return {
    arrived(revision) {
      if (revision !== undefined) {
        const known = seen;
        seen = revision;
        if (known === undefined || known === revision) return;
      }
      if (client.isMutating()) held = true;
      else void refresh();
    },
    stop: unsubscribe,
  };
}

/** Something happened to the stream outside a mutation the page made (a reminder fired): read it and the counter again. */
export function invalidateStream(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: keys.threads });
  void client.invalidateQueries({ queryKey: keys.attention });
}

/**
 * A decision the server refused may be one on an item that has changed since it was drawn (AM-4): the stream and every
 * item open on the page are read again, so the person sees what the item says now beside the reason.
 */
export function readItemsAgain(client: QueryClient): void {
  invalidateStream(client);
  void client.invalidateQueries({ queryKey: keys.anyThread });
}

/** The proposal thread the calendar page sits beside: the open one, else the latest one on the topic. */
export const pickProposalThread = (list: Thread[]): Thread | null =>
  list.find(t => t.state === 'open' && t.topic === TALK_PLANNING_TOPIC) ??
  list.find(t => t.topic === TALK_PLANNING_TOPIC) ??
  null;
