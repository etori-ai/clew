import { useCallback, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { EntranceAdminView, EntranceDocument } from '@clew/contracts/entrances';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { newestOf } from './entrance-draft';

/** The server's own sentence for a draft saved by someone else since it was read, in case its answer carries none. */
const CONFLICT = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
/** What a control or a dialog says while the page is stopped by a conflict: nothing is sent until it is read in again. */
export const STOPPED = 'Någon annan har ändrat ingången. Läs in den igen innan du ändrar något.';
/** Said after a refusal's own words: everything not yet saved is taken back, so the editor sees what the server has. */
const TAKEN_BACK = 'Det som inte hann sparas är taget tillbaka.';

/** What a page draws of the draft's saving: the changes on their way, the save's state and why it stopped. */
export interface DraftState {
  /** The draft with the changes not yet saved, or null when nothing waits. */
  working: EntranceDocument | null;
  saving: boolean;
  /** A draft saved by someone else since: nothing is sent until it is read in again. */
  conflict: string | null;
  /** Why the last save was refused, after which what it carried was taken back. */
  failure: string | null;
  /** The refusal's own words, as the server said them: what a field that made the change shows on itself. */
  refusal: string | null;
  /** What the last save answered with: drawn over an older read that lands after it. */
  saved: EntranceAdminView | null;
}

/**
 * One entrance's saving, shared by every page that changes it (Innehåll, Inställningar, "Lägg till"), so a change made
 * on one page waits for the save another page has on its way. The whole draft is sent with `PUT /draft` and the
 * revision it was made against, one save at a time; changes made while a save is on its way go together when it
 * answers, against the revision that answer gave, so a run of changes never conflicts with itself.
 *
 * What the server refuses is never overwritten (the build plan's slice 1c): a draft saved since by someone else (409)
 * stops every change, which `change` then refuses where it is made, until the draft is read in again (`reload`); any
 * other refusal takes back everything not yet saved and says so (`failure`). Each change has its own answer, so what a
 * page says of a change that was saved is said even when a later one is refused.
 */
class EntranceSaving {
  private state: DraftState = {
    working: null,
    saving: false,
    conflict: null,
    failure: null,
    refusal: null,
    saved: null,
  };
  private readonly listeners = new Set<() => void>();
  private doc: EntranceDocument | null = null;
  private revision = 0;
  private dirty = false;
  private made = 0;
  private running: Promise<void> | null = null;
  private waiting: Array<{ upTo: number; resolve: (saved: boolean) => void }> = [];

  constructor(
    private readonly client: QueryClient,
    private readonly slug: string,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  snapshot = () => this.state;
  private set(patch: Partial<DraftState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  private get key() {
    return keys.admin.entrance(this.slug);
  }
  /** The draft as the server last said it: the cache, unless the last save answered with a newer revision. */
  current = () => newestOf(this.client.getQueryData<EntranceAdminView>(this.key), this.state.saved);
  /**
   * A change of the draft, drawn now and saved after: its own answer, true once a save that holds it went through.
   * Null when it is refused where it is made: the draft is not read yet, or a conflict stopped the page.
   */
  change = (edit: (document: EntranceDocument) => EntranceDocument): Promise<boolean> | null => {
    const current = this.current();
    if (!current || this.state.conflict) return null;
    if (!this.running) this.revision = current.revision;
    this.doc = edit(this.doc ?? current.draft);
    this.dirty = true;
    const made = ++this.made;
    const answer = new Promise<boolean>(resolve => this.waiting.push({ upTo: made, resolve }));
    this.set({ working: this.doc, failure: null, refusal: null });
    if (!this.running) this.running = this.flush();
    return answer;
  };
  /** Resolves once every change made so far has its answer: true when the last of them was saved. */
  settled = (): Promise<boolean> => {
    if (!this.running) return Promise.resolve(!this.state.conflict);
    const upTo = this.made;
    return new Promise<boolean>(resolve => this.waiting.push({ upTo, resolve }));
  };
  private answer(upTo: number, saved: boolean) {
    const done = this.waiting.filter(w => w.upTo <= upTo);
    this.waiting = this.waiting.filter(w => w.upTo > upTo);
    for (const w of done) w.resolve(saved);
  }
  private async flush() {
    this.set({ saving: true });
    try {
      while (this.dirty && this.doc) {
        this.dirty = false;
        const sent = this.made;
        // A read of the draft on its way (the window took the focus) would answer with what this save replaces.
        await this.client.cancelQueries({ queryKey: this.key });
        const answer = await api.admin.changeEntrance(this.slug, { revision: this.revision, document: this.doc });
        this.revision = answer.revision;
        this.client.setQueryData<EntranceAdminView>(this.key, answer);
        this.set({ saved: answer });
        this.answer(sent, true);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) this.set({ conflict: errorMessage(error, CONFLICT) });
      else {
        const refusal = errorMessage(error, 'Ändringen kunde inte sparas.');
        this.set({ failure: `${refusal} ${TAKEN_BACK}`, refusal });
        void this.client.invalidateQueries({ queryKey: this.key });
      }
      this.answer(Infinity, false);
    } finally {
      this.doc = null;
      this.dirty = false;
      this.running = null;
      this.set({ working: null, saving: false });
      // The list's row says what the draft holds and whether it differs from what is published.
      void this.client.invalidateQueries({ queryKey: keys.admin.entranceList });
    }
  }
  /** The draft as the server now has it, after a conflict: the editor's change is to be made again on it. */
  reload = async () => {
    this.set({ saved: null });
    await this.client.refetchQueries({ queryKey: this.key, exact: true });
    this.set({ conflict: null, failure: null, refusal: null });
  };
  /** A conflict found by another write (a publish made against a revision saved since). */
  conflicted = (message: string) => this.set({ conflict: message || CONFLICT });
  clearFailure = () => this.set({ failure: null, refusal: null });
  /** The last refusal's own words, read when a change's answer has said it was not saved. */
  lastRefusal = () => this.state.refusal;
}

/** One saving per entrance and session: the query client is the session's (D33), so nothing of one outlives it. */
const savings = new WeakMap<QueryClient, Map<string, EntranceSaving>>();
function savingOf(client: QueryClient, slug: string): EntranceSaving {
  let bySlug = savings.get(client);
  if (!bySlug) savings.set(client, (bySlug = new Map()));
  let saving = bySlug.get(slug);
  if (!saving) bySlug.set(slug, (saving = new EntranceSaving(client, slug)));
  return saving;
}

/**
 * One entrance's draft as a page works on it: the read, the draft as the editor sees it (their changes on their way,
 * else the newer of the read and the last save's answer), and the entrance's one shared saving (`EntranceSaving`).
 */
export function useEntranceDraft(slug: string) {
  const client = useQueryClient();
  const query = useQuery(adminQueries.entrance(slug));
  const saving = savingOf(client, slug);
  const state = useSyncExternalStore(saving.subscribe, saving.snapshot, saving.snapshot);
  const view = newestOf(query.data, state.saved);
  /** A change, and whether it was saved: for a form that says "Sparat" only then. False when it was refused. */
  const save = useCallback(
    async (edit: (document: EntranceDocument) => EntranceDocument): Promise<boolean> =>
      (await saving.change(edit)) ?? false,
    [saving],
  );
  return {
    query,
    view,
    document: state.working ?? view?.draft,
    /** The draft as the server last said it, read now: what a publish is made against once nothing waits. */
    current: saving.current,
    change: saving.change,
    save,
    settled: saving.settled,
    saving: state.saving,
    conflict: state.conflict,
    failure: state.failure,
    clearFailure: saving.clearFailure,
    /** The server's own words for the refusal that answered the last change not saved, for the field that made it. */
    refusal: saving.lastRefusal,
    reload: saving.reload,
    conflicted: saving.conflicted,
  };
}
export type EntranceDraft = ReturnType<typeof useEntranceDraft>;
