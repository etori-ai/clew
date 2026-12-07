import { useCallback, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { EntranceAdminView, EntranceDocument } from '@clew/contracts/entrances';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { newestOf, problemId, sameDocument, tidyDocument, type ProblemAt } from './entrance-draft';
import { documentProblems } from './entrance-page-draft';

/** The server's own sentence for a draft saved by someone else since it was read, in case its answer carries none. */
const CONFLICT = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
/** What a control or a dialog says while the page is stopped by a conflict: nothing is sent until it is read in again. */
export const STOPPED = 'Någon annan har ändrat ingången. Läs in den igen innan du ändrar något.';

/** The draft as the editor has changed it and not yet saved, and the revision of the saved draft it was made over. */
export interface Held {
  id: string;
  document: EntranceDocument;
  revision: number;
}
/** What the pages of an entrance draw of its draft's editing and saving. */
export interface DraftState {
  /** What the editor has changed and not yet saved, or null when nothing is held. */
  held: Held | null;
  saving: boolean;
  /** A draft saved by someone else since: nothing is sent until it is read in again. */
  conflict: string | null;
  /** What the last save answered with: drawn over an older read that lands after it. */
  saved: EntranceAdminView | null;
  /** What the draft held cannot be saved with, by its field (`problemId`), from the browser's check before a save. */
  problems: Readonly<Record<string, string>>;
  /** Why the server refused the last save, said under the page's head, with what was written kept. */
  saveProblem: string | null;
  /** A problem a page of the entrance other than the one saving draws: shown there once that page is open. */
  pending: ProblemAt | null;
}
/** What "Spara ändringar" came to. */
export type SaveOutcome =
  | { kind: 'saved' }
  | { kind: 'problems'; found: Array<{ at: ProblemAt; message: string }> }
  | { kind: 'refused' }
  | { kind: 'stopped' }
  | { kind: 'none' };

/**
 * One entrance's draft as its pages edit it, shared by every page of the entrance (its workspace, a guidance page's
 * editor, the page of offers for a page's cards) for the session (the product owner, 2026-12-04: "Ja, samma läge").
 * Every change is held here and drawn at once on whichever page is open, and nothing is sent until "Spara ändringar",
 * which sends the whole draft once, tidied, against the revision the first change was made over (`PUT /draft`). So the
 * draft goes with the editor from the workspace to a page's editor and back unsaved, and a page made in the workspace
 * can be written at once.
 *
 * What the browser can see the server would refuse is found before anything is sent (`documentProblems`), each at its
 * field. A refusal of the server's is kept to be said under the head, and nothing written is taken back. A draft saved
 * since by someone else (409) stops every change until the draft is read in again (`reload`), which lets go of what
 * was held. Changes made while a save is on its way stay held over the draft it saved.
 */
class EntranceSaving {
  private state: DraftState = {
    held: null,
    saving: false,
    conflict: null,
    saved: null,
    problems: {},
    saveProblem: null,
    pending: null,
  };
  private readonly listeners = new Set<() => void>();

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
  /**
   * A change held and drawn at once. False when it cannot be made: the draft is not read yet, or a conflict stopped
   * the pages.
   */
  hold = (
    current: EntranceAdminView | undefined,
    change: (document: EntranceDocument) => EntranceDocument,
  ): boolean => {
    if (!current || this.state.conflict) return false;
    const held = this.state.held;
    this.set({
      held: {
        id: held?.id ?? current.id,
        document: change(held?.document ?? current.draft),
        revision: held?.revision ?? current.revision,
      },
    });
    return true;
  };
  /** Everything held let go ("Ångra ändringar", or leaving without saving): the pages draw the draft as it is saved. */
  letGo = () => this.set({ held: null, problems: {}, saveProblem: null, pending: null });
  /** The problems of the fields whose ids begin with one of these: the field has been written in again. */
  clearProblems = (...prefixes: string[]) => {
    const kept = Object.entries(this.state.problems).filter(([id]) => !prefixes.some(p => id.startsWith(p)));
    if (kept.length !== Object.keys(this.state.problems).length) this.set({ problems: Object.fromEntries(kept) });
  };
  /** A problem for the page of the entrance that draws it, once that page is open; null once it is shown. */
  point = (at: ProblemAt | null) => this.set({ pending: at });
  /** "Spara ändringar": the whole draft held, checked, tidied and sent once. */
  save = async (): Promise<SaveOutcome> => {
    const held = this.state.held;
    if (!held || this.state.conflict || this.state.saving) return { kind: 'none' };
    const sent = held.document;
    const tidy = tidyDocument(sent);
    const found = documentProblems(tidy);
    if (found.length) {
      this.set({ problems: Object.fromEntries(found.map(p => [problemId(p.at), p.message])), saveProblem: null });
      return { kind: 'problems', found };
    }
    // A read of the draft on its way (the window took the focus) would answer with what this save replaces.
    await this.client.cancelQueries({ queryKey: this.key });
    this.set({ saving: true, saveProblem: null, problems: {} });
    try {
      const answer = await api.admin.changeEntrance(this.slug, {
        id: held.id,
        revision: held.revision,
        document: tidy,
      });
      this.client.setQueryData<EntranceAdminView>(this.key, answer);
      // What was written while the save was on its way is still held, over the draft just saved.
      const now = this.state.held;
      this.set({
        saved: answer,
        held: now && now.document !== sent ? { ...now, revision: answer.revision } : null,
      });
      return { kind: 'saved' };
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        this.set({ conflict: errorMessage(error, CONFLICT) });
        return { kind: 'stopped' };
      }
      const words = errorMessage(error, 'Ändringarna kunde inte sparas.');
      this.set({ saveProblem: `Ändringarna sparades inte. ${words} Det du har ändrat står kvar.` });
      return { kind: 'refused' };
    } finally {
      this.set({ saving: false });
      // The list's row says what the draft holds and whether it differs from what is published.
      void this.client.invalidateQueries({ queryKey: keys.admin.entranceList });
    }
  };
  /** The draft as the server now has it, after a conflict: what was held over the old draft is let go. */
  reload = async () => {
    try {
      await this.client.cancelQueries({ queryKey: this.key, exact: true });
      const current = await this.client.fetchQuery({ ...adminQueries.entrance(this.slug), staleTime: 0 });
      this.set({ saved: current, conflict: null, held: null, problems: {}, saveProblem: null, pending: null });
    } catch {
      this.set({ saveProblem: 'Ingången kunde inte läsas in. Dina ändringar står kvar. Försök igen.' });
    }
  };
  /** A conflict found by another write (a publish made against a revision saved since). */
  conflicted = (message: string) => this.set({ conflict: message || CONFLICT });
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
 * Forgets an entrance's saving: when it is removed, and when one is made at its address, so nothing of an entrance that
 * was there before (its held changes, its last save's answer, a conflict) is drawn over the new one's draft.
 */
export function forgetSaving(client: QueryClient, slug: string): void {
  savings.get(client)?.delete(slug);
}

/**
 * One entrance's draft as a page works on it: the read, the draft as it is saved (`view`), the draft as the editor
 * has it (`document`: what is held, else what is saved), whether anything held differs from what is saved (`dirty`),
 * and the entrance's one shared saving (`EntranceSaving`).
 */
export function useEntranceDraft(slug: string) {
  const client = useQueryClient();
  const query = useQuery(adminQueries.entrance(slug));
  const saving = savingOf(client, slug);
  const state = useSyncExternalStore(saving.subscribe, saving.snapshot, saving.snapshot);
  const view = newestOf(query.data, state.saved);
  const held = state.held;
  const dirty = !!held && !!view && !sameDocument(tidyDocument(held.document), view.draft);
  return {
    query,
    view,
    document: held?.document ?? view?.draft,
    dirty,
    hold: useCallback(
      (change: (document: EntranceDocument) => EntranceDocument) => saving.hold(view, change),
      [saving, view],
    ),
    letGo: saving.letGo,
    save: saving.save,
    problems: state.problems,
    clearProblems: saving.clearProblems,
    saveProblem: state.saveProblem,
    pending: state.pending,
    point: saving.point,
    saving: state.saving,
    conflict: state.conflict,
    reload: useCallback(() => saving.reload(), [saving]),
    conflicted: saving.conflicted,
  };
}
export type EntranceDraft = ReturnType<typeof useEntranceDraft>;
