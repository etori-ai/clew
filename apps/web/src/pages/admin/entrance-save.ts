import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EntranceAdminView, EntranceDocument } from '@clew/contracts/entrances';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';

/** The server's own sentence for a draft saved by someone else since it was read, in case its answer carries none. */
const CONFLICT = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
/** The changes waiting to be saved, the revision they are made against, the save on its way and what it saved last. */
interface Queue {
  doc: EntranceDocument | null;
  revision: number;
  dirty: boolean;
  busy: Promise<boolean> | null;
  saved: EntranceAdminView | null;
}
const emptyQueue = (): Queue => ({ doc: null, revision: 0, dirty: false, busy: null, saved: null });

/**
 * One entrance's draft as its editors work on it (D165 item 4): the whole document is sent with `PUT /draft` and the
 * revision it was made against. A change is drawn at once and saved after it, one save at a time; changes made while
 * a save is on its way are sent together when it answers, against the revision that answer gave, so a run of moves is
 * one revision after another and never a conflict with itself.
 *
 * What the server refuses is never overwritten (the build plan's slice 1c): a draft saved since by someone else (409)
 * stops the page's changes, drawn as the server last answered, until the editor reads it in again (`reload`); any other
 * refusal takes the change back and says why (`failure`). `settled` resolves once every change is saved, true when it
 * was, so a publish is made against the revision the editor sees.
 */
export function useEntranceDraft(slug: string) {
  const client = useQueryClient();
  const query = useQuery(adminQueries.entrance(slug));
  const server = query.data;
  const [working, setWorking] = useState<EntranceDocument | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const stopped = useRef(false);
  const queue = useRef<Queue>(emptyQueue());
  // Another entrance in the same page (a link followed from one to the next): nothing of the first stays.
  useEffect(() => {
    queue.current = emptyQueue();
    stopped.current = false;
    setWorking(null);
    setConflict(null);
    setFailure(null);
  }, [slug]);

  const flush = useCallback(async (): Promise<boolean> => {
    const q = queue.current;
    setSaving(true);
    let saved = true;
    try {
      while (q.dirty && q.doc) {
        q.dirty = false;
        // A read of the draft on its way (the window took the focus) would answer with what this save replaces.
        await client.cancelQueries({ queryKey: keys.admin.entrance(slug) });
        const answer = await api.admin.changeEntrance(slug, { revision: q.revision, document: q.doc });
        q.revision = answer.revision;
        q.saved = answer;
        client.setQueryData<EntranceAdminView>(keys.admin.entrance(slug), answer);
      }
    } catch (error) {
      saved = false;
      if (error instanceof ApiError && error.status === 409) {
        stopped.current = true;
        setConflict(errorMessage(error, CONFLICT));
      } else {
        setFailure(errorMessage(error, 'Ändringen kunde inte sparas.'));
        void client.invalidateQueries({ queryKey: keys.admin.entrance(slug) });
      }
    } finally {
      q.doc = null;
      q.dirty = false;
      q.busy = null;
      setWorking(null);
      setSaving(false);
      // The list's row says what the draft holds and whether it differs from what is published.
      void client.invalidateQueries({ queryKey: keys.admin.entranceList });
    }
    return saved;
  }, [client, slug]);

  /** A change of the draft, drawn now and saved after. False when nothing was changed: not read yet, or stopped. */
  const change = useCallback(
    (edit: (document: EntranceDocument) => EntranceDocument): boolean => {
      // The cache, not the last render: a save that has just answered is there before the page has drawn it. A read
      // that answered after it with an older revision gives way to what this page saved last.
      const q = queue.current;
      const cached = client.getQueryData<EntranceAdminView>(keys.admin.entrance(slug));
      const current = cached && q.saved && q.saved.revision > cached.revision ? q.saved : cached;
      if (!current || stopped.current) return false;
      if (!q.busy) q.revision = current.revision;
      q.doc = edit(q.doc ?? current.draft);
      q.dirty = true;
      setWorking(q.doc);
      setFailure(null);
      if (!q.busy) q.busy = flush();
      return true;
    },
    [client, flush, slug],
  );
  /** Resolves once nothing waits to be saved: true when the last save went through. */
  const settled = useCallback((): Promise<boolean> => queue.current.busy ?? Promise.resolve(!stopped.current), []);
  /** A change, and whether it was saved: for a form that says "Sparat" or closes only then. */
  const save = useCallback(
    async (edit: (document: EntranceDocument) => EntranceDocument): Promise<boolean> =>
      change(edit) ? settled() : false,
    [change, settled],
  );
  /** The draft as the server now has it, after a conflict: the editor's change is to be made again on it. */
  const reload = useCallback(async () => {
    queue.current = emptyQueue();
    await query.refetch();
    stopped.current = false;
    setConflict(null);
    setFailure(null);
  }, [query]);
  /** A conflict found by another write (a publish made against a revision saved since). */
  const conflicted = useCallback((message: string) => {
    stopped.current = true;
    setConflict(message || CONFLICT);
  }, []);
  return {
    query,
    view: server,
    /** The draft as the editor sees it: their changes on their way, else the server's. */
    document: working ?? server?.draft,
    change,
    save,
    settled,
    saving,
    conflict,
    failure,
    clearFailure: () => setFailure(null),
    reload,
    conflicted,
  };
}
export type EntranceDraft = ReturnType<typeof useEntranceDraft>;
