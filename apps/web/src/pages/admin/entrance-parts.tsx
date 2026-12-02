import { useCallback, useEffect, useRef } from 'react';
import { CompletionFeedback, useToast } from '@clew/ui';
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
 * Says what a change of the draft did once it is saved, as the administration's other completions are said (Astryx's
 * toast, mirrored into the live region Aviseringar): never before, so a refused change is said only as its refusal.
 */
export function useSaidWhenSaved(settled: EntranceDraft['settled'], slug: string): (message: string) => void {
  const toast = useToast();
  return useCallback(
    (message: string) =>
      void settled().then(saved => {
        if (saved) toast({ body: <CompletionFeedback>{message}</CompletionFeedback>, uniqueID: 'entrance:' + slug });
      }),
    [settled, slug, toast],
  );
}
