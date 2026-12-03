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
/** Said after a refusal's own words: what was not saved is taken back, so the editor sees what the server has. */
const TAKEN_BACK = 'Det som inte hann sparas är taget tillbaka.';

/** What a page draws of the draft's saving: the changes on their way, the save's state and why it stopped. */
export interface DraftState {
  /** The draft with the changes not yet saved, or null when nothing waits. */
  working: EntranceDocument | null;
  saving: boolean;
  /** A draft saved by someone else since: nothing is sent until it is read in again. */
  conflict: string | null;
  /** Why a change was refused, or the save failed, after which what it carried was taken back. */
  failure: string | null;
  /** What the last save answered with: drawn over an older read that lands after it. */
  saved: EntranceAdminView | null;
}
/** One change's own answer: whether it was saved, and when the server refused it, its words. */
export interface ChangeAnswer {
  saved: boolean;
  refusal: string | null;
}
type Edit = (document: EntranceDocument) => EntranceDocument;
interface Pending {
  edit: Edit;
  /** The page that made it says a refusal where the change was made, so the page's own line does not say it again. */
  placed: boolean;
  resolve: (answer: ChangeAnswer) => void;
}
type Sent = { saved: true } | { refused: string } | { stopped: true };

/**
 * One entrance's saving, shared by every page that changes it (Innehåll, Inställningar, "Lägg till", a page's editor),
 * so a change made on one page waits for the save another page has on its way. The whole draft is sent with
 * `PUT /draft` and the revision it was made against, one save at a time; changes made while a save is on its way go
 * together when it answers, against the revision that answer gave, so a run of changes never conflicts with itself.
 *
 * What the server refuses is never overwritten (the build plan's slice 1c): a draft saved since by someone else (409)
 * stops every change, which `change` then refuses where it is made, until the draft is read in again (`reload`). A
 * refusal (400) names no change: when the save that was refused carried several, each is sent again alone, so only the
 * one the server refuses is taken back and every other keeps its place. A save that fails for any other reason takes
 * back everything not yet saved. Each change has its own answer with the refusal's own words (`submit`), and a refusal
 * no page places where it was made is said once in the page's line (`failure`).
 */
class EntranceSaving {
  private state: DraftState = { working: null, saving: false, conflict: null, failure: null, saved: null };
  private readonly listeners = new Set<() => void>();
  /** The draft as the server last answered while a run of saves is on: what the changes waiting are made over. */
  private base: EntranceDocument | null = null;
  private revision = 0;
  /** The changes on their way, in the order made, and those made since. */
  private sending: Pending[] = [];
  private queue: Pending[] = [];
  private running: Promise<void> | null = null;
  /** The answer of the change made last: what `settled` waits for. */
  private latest: Promise<ChangeAnswer> | null = null;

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
   * A change of the draft, drawn now and saved after, with its own answer: saved, or refused with the server's words.
   * Null when it is refused where it is made: the draft is not read yet, or a conflict stopped the page. `placed`: the
   * page that makes it says a refusal of it where it was made, and the page's line does not.
   */
  submit = (edit: Edit, placed = false): Promise<ChangeAnswer> | null => {
    const current = this.current();
    if (!current || this.state.conflict) return null;
    if (!this.running) {
      this.base = current.draft;
      this.revision = current.revision;
    }
    const answer = new Promise<ChangeAnswer>(resolve => this.queue.push({ edit, placed, resolve }));
    this.latest = answer;
    this.set({ failure: null });
    this.draw();
    if (!this.running) this.running = this.flush();
    return answer;
  };
  /** A change, and whether it was saved: false when it was refused or the save failed. */
  change = (edit: Edit): Promise<boolean> | null => this.submit(edit)?.then(answer => answer.saved) ?? null;
  /** Resolves once every change made so far has its answer: true when the last of them was saved. */
  settled = (): Promise<boolean> =>
    this.running && this.latest ? this.latest.then(answer => answer.saved) : Promise.resolve(!this.state.conflict);
  /** The draft as the editor sees it: what the server last answered, with every change not yet saved made over it. */
  private draw() {
    const waiting = [...this.sending, ...this.queue];
    this.set({ working: this.base && waiting.length ? waiting.reduce((d, p) => p.edit(d), this.base) : null });
  }
  private async send(batch: readonly Pending[]): Promise<Sent> {
    // A read of the draft on its way (the window took the focus) would answer with what this save replaces.
    await this.client.cancelQueries({ queryKey: this.key });
    try {
      const document = batch.reduce((d, p) => p.edit(d), this.base!);
      const answer = await api.admin.changeEntrance(this.slug, { revision: this.revision, document });
      this.revision = answer.revision;
      this.base = answer.draft;
      this.client.setQueryData<EntranceAdminView>(this.key, answer);
      this.set({ saved: answer });
      return { saved: true };
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        this.set({ conflict: errorMessage(error, CONFLICT) });
        return { stopped: true };
      }
      if (error instanceof ApiError && error.status === 400)
        return { refused: errorMessage(error, 'Ändringen kunde inte sparas.') };
      this.set({ failure: `${errorMessage(error, 'Ändringen kunde inte sparas.')} ${TAKEN_BACK}` });
      void this.client.invalidateQueries({ queryKey: this.key });
      return { stopped: true };
    }
  }
  private refuse(pending: Pending, words: string) {
    pending.resolve({ saved: false, refusal: words });
    if (!pending.placed) this.set({ failure: `${words} ${TAKEN_BACK}` });
  }
  /** Everything not yet answered, answered as not saved: after a conflict or a save that failed. */
  private drop(rest: readonly Pending[]) {
    for (const pending of [...rest, ...this.queue.splice(0)]) pending.resolve({ saved: false, refusal: null });
  }
  private async flush() {
    this.set({ saving: true });
    try {
      while (this.queue.length) {
        const batch = this.queue.splice(0);
        this.sending = batch;
        const sent = await this.send(batch);
        if ('saved' in sent) for (const pending of batch) pending.resolve({ saved: true, refusal: null });
        else if ('stopped' in sent) return this.drop(batch);
        else if (batch.length === 1) this.refuse(batch[0]!, sent.refused);
        else
          // One refusal names no change: each is sent again alone, so only the one refused is taken back.
          for (const [i, pending] of batch.entries()) {
            this.sending = batch.slice(i);
            this.draw();
            const alone = await this.send([pending]);
            if ('saved' in alone) pending.resolve({ saved: true, refusal: null });
            else if ('stopped' in alone) return this.drop(batch.slice(i));
            else this.refuse(pending, alone.refused);
          }
        this.sending = [];
        this.draw();
      }
    } finally {
      this.sending = [];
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
    this.set({ conflict: null, failure: null });
  };
  /** A conflict found by another write (a publish made against a revision saved since). */
  conflicted = (message: string) => this.set({ conflict: message || CONFLICT });
  clearFailure = () => this.set({ failure: null });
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
    /**
     * A change whose refusal the page says where it was made (a field, a dialog): its answer carries the server's own
     * words, and the page's line does not say them again.
     */
    changePlaced: useCallback((edit: Edit) => saving.submit(edit, true), [saving]),
    save,
    settled: saving.settled,
    saving: state.saving,
    conflict: state.conflict,
    failure: state.failure,
    clearFailure: saving.clearFailure,
    reload: saving.reload,
    conflicted: saving.conflicted,
  };
}
export type EntranceDraft = ReturnType<typeof useEntranceDraft>;
