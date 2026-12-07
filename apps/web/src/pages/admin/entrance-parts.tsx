import { useCallback, useEffect, useRef } from 'react';
import { Banner, Button, CompletionFeedback, Text, useAnnounce, useToast } from '@clew/ui';
import type { EntranceDraft } from './entrance-save';

/**
 * Sends the focus to an element by its id once the page has drawn the change that put it there: the row after one
 * removed, a section's heading, the button that moved a section. Two frames, so a dialog that closes first has given
 * the focus back to what opened it before this takes it on.
 */
export function useFocusLater(): (id: string) => void {
  const frames = useRef<number[]>([]);
  // A page that is left takes nothing of its own with it.
  useEffect(() => () => frames.current.forEach(cancelAnimationFrame), []);
  return useCallback((id: string) => {
    frames.current.push(
      requestAnimationFrame(() => {
        frames.current.push(requestAnimationFrame(() => document.getElementById(id)?.focus()));
      }),
    );
  }, []);
}

/**
 * Says what a change of the draft did once that change is saved, as the administration's other completions are said
 * (Astryx's toast, mirrored into the live region Aviseringar): never before, so a refused change is said only as its
 * refusal, and a later change that is refused does not keep an earlier one that was saved from being said.
 */
export function useSaidWhenSaved(slug: string): (message: string, answer: Promise<boolean> | null) => void {
  const toast = useToast();
  return useCallback(
    (message: string, answer: Promise<boolean> | null) =>
      void answer?.then(saved => {
        if (saved) toast({ body: <CompletionFeedback>{message}</CompletionFeedback>, uniqueID: 'entrance:' + slug });
      }),
    [slug, toast],
  );
}

/** The id of "Läs in igen", where the focus goes when a conflict stops the page. */
export const RELOAD_ID = 'entrance-reload';

/**
 * What stops or undoes the editor's changes, said where the page is and spoken as it happens (4.1.3): a draft saved by
 * someone else since, with "Läs in igen", which takes the focus, as the one way on; and a refusal that took back what
 * was not yet saved, in the server's words. Astryx's Banner is no live region, so both are announced by Astryx's own
 * announcer, assertively, since what the editor did was not kept.
 */
export function DraftTrouble({ draft }: { draft: Pick<EntranceDraft, 'conflict' | 'failure' | 'reload' | 'query'> }) {
  const announce = useAnnounce();
  const seen = useRef({ conflict: draft.conflict, failure: draft.failure });
  useEffect(() => {
    const before = seen.current;
    seen.current = { conflict: draft.conflict, failure: draft.failure };
    if (draft.conflict && draft.conflict !== before.conflict) {
      announce(`${draft.conflict} ${STOPPED_SAID}`, 'assertive');
      requestAnimationFrame(() => document.getElementById(RELOAD_ID)?.focus());
    } else if (draft.failure && draft.failure !== before.failure) announce(draft.failure, 'assertive');
  }, [draft.conflict, draft.failure, announce]);
  return (
    <>
      {draft.conflict && (
        // Nothing of the editor's is sent over a draft someone else saved: the page stops until it is read in again.
        <Banner
          status="warning"
          container="section"
          collapsible={false}
          title={draft.conflict}
          description={STOPPED_SAID}
          endContent={
            <Button
              id={RELOAD_ID}
              variant="secondary"
              size="sm"
              label="Läs in igen"
              isLoading={draft.query.isFetching}
              onClick={() => void draft.reload()}
            />
          }
        />
      )}
      {draft.failure && (
        <Text as="p" color="accent">
          {draft.failure}
        </Text>
      )}
    </>
  );
}
const STOPPED_SAID = 'Det du ser är ingången som den sparades senast. Det du ändrade efter det sparades inte.';
