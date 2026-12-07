import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertDialog,
  Badge,
  Banner,
  Button,
  CompletionFeedback,
  Dialog,
  DialogHeader,
  HStack,
  Text,
  useAnnounce,
  useToast,
} from '@clew/ui';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { STOPPED, type EntranceDraft } from './entrance-save';
import { entranceHref, leavingTo, pageEditorHref } from './entrance-address';
import { onAPage, problemId, type ProblemAt } from './entrance-draft';
import { pageByKey } from './entrance-page-draft';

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

/** Says that something was done, as the administration's other completions are said (Astryx's toast, mirrored into Aviseringar). */
export function useSaid(slug: string): (message: string) => void {
  const toast = useToast();
  return useCallback(
    (message: string) =>
      toast({ body: <CompletionFeedback>{message}</CompletionFeedback>, uniqueID: 'entrance:' + slug }),
    [slug, toast],
  );
}

/** The id of "Läs in igen", where the focus goes when a conflict stops the page. */
export const RELOAD_ID = 'entrance-reload';
/** The id of the line under the head that says why the server refused a save, which takes the focus then. */
export const SAVE_PROBLEM_ID = 'entrance-save-problem';

/**
 * What stops the editor's changes, said where the page is and spoken as it happens (4.1.3): a draft saved by someone
 * else since, with "Läs in igen", which takes the focus, as the one way on. Where something is held (`unsaved`), it says
 * that the changes stand until the entrance is read in again, and that reading it in lets go of them. Astryx's Banner
 * is no live region, so it is announced by Astryx's own announcer, assertively.
 */
export function DraftTrouble({
  draft,
  unsaved = false,
}: {
  draft: Pick<EntranceDraft, 'conflict' | 'reload' | 'query'>;
  /** The page holds changes not yet saved: reading the entrance in again lets go of them, and says so. */
  unsaved?: boolean;
}) {
  const said = unsaved ? UNSAVED_SAID : STOPPED_SAID;
  const announce = useAnnounce();
  const seen = useRef(draft.conflict);
  useEffect(() => {
    const before = seen.current;
    seen.current = draft.conflict;
    if (draft.conflict && draft.conflict !== before) {
      announce(`${draft.conflict} ${said}`, 'assertive');
      requestAnimationFrame(() => document.getElementById(RELOAD_ID)?.focus());
    }
  }, [draft.conflict, announce, said]);
  return draft.conflict ? (
    // Nothing of the editor's is sent over a draft someone else saved: the page stops until it is read in again.
    <Banner
      status="warning"
      container="section"
      collapsible={false}
      title={draft.conflict}
      description={said}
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
  ) : null;
}
const STOPPED_SAID = 'Det du ser är ingången som den sparades senast.';
const UNSAVED_SAID =
  'Dina ändringar är inte sparade och står kvar här tills du läser in ingången igen. Då försvinner de, och du ser ingången som den sparades senast.';

/** Runs something once the page has drawn the change that called for it: two frames, as `useFocusLater` waits. */
export function useAfterDraw(): (run: () => void) => void {
  const frames = useRef<number[]>([]);
  useEffect(() => () => frames.current.forEach(cancelAnimationFrame), []);
  return useCallback((run: () => void) => {
    frames.current.push(requestAnimationFrame(() => frames.current.push(requestAnimationFrame(run))));
  }, []);
}

/**
 * Asks before an entrance's editing is left while it holds unsaved changes (D169, the product owner, 2026-12-04): a
 * link pressed anywhere on the page that leads out of the entrance's pages (`path` and every address under it: its
 * workspace, its guidance pages' editors, its page of offers, where the held draft goes with the editor) is stopped and
 * handed to `ask` with where it leads; closing or reloading the tab gets the browser's own question (`beforeunload`).
 * The app's router is a `BrowserRouter`, where React Router's `useBlocker` is not available (it needs a data router),
 * so the links are caught as they are pressed; the browser's Back and Forward are not, and what is held stays held
 * for the session then.
 */
export function useLeaveGuard(active: boolean, path: string, ask: (to: string) => void): void {
  const asking = useRef(ask);
  asking.current = ask;
  useEffect(() => {
    if (!active) return;
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const to = leavingTo(link.href, window.location.origin, path);
      if (!to) return;
      // Before the router's own handler, which never sees it.
      event.preventDefault();
      event.stopPropagation();
      asking.current(to);
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [active, path]);
}

/**
 * The unsaved state of an entrance's editing, one implementation for its every page (the workspace, a guidance page's
 * editor, the page of offers for a page's cards; the product owner, 2026-12-04): the draft held in the entrance's one
 * saving (`entrance-save.ts`) and what the page draws of it.
 *
 * - `status`: "Osparade ändringar" beside the page's state, while what is held differs from what is saved.
 * - `actions`: "Ångra ändringar", which asks first, and "Spara ändringar" (primary) in its place at the end of the
 *   title's line; a page with a "Publicera" offers it only while nothing is held (`dirty`).
 * - `trouble`: a conflict's banner, and the line that says why the server refused a save, with the work kept.
 * - `dialogs`: the confirmation of "Ångra ändringar" and the question before the entrance is left with something held.
 *
 * "Spara ändringar" checks the whole draft first: a problem this page draws (`handles`) is shown here at its field
 * (`goTo`); one another page of the entrance draws is shown there, which the editor is taken to. Saved, it says so and
 * the focus goes to the page's title; refused, the server's words stand under the head with the focus on them.
 */
export function useHeldEditing({
  slug,
  draft,
  title,
  handles,
  goTo,
}: {
  slug: string;
  draft: EntranceDraft;
  title: RefObject<HTMLHeadingElement | null>;
  /** Whether this page draws the field a problem stands at. */
  handles: (at: ProblemAt) => boolean;
  /** Draws the field (its card or entry selected, its tab opened) and gives it the focus. */
  goTo: (at: ProblemAt) => void;
}) {
  const navigate = useNavigate();
  const announce = useAnnounce();
  const said = useSaid(slug);
  const after = useAfterDraw();
  const [undoing, setUndoing] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  useLeaveGuard(draft.dirty, entranceHref(slug), setLeaving);
  // A problem found by a save made on another page of the entrance, which this one draws: shown once it is drawn.
  const showing = useRef({ handles, goTo });
  showing.current = { handles, goTo };
  useEffect(() => {
    const at = draft.pending;
    if (!at || !showing.current.handles(at)) return;
    draft.point(null);
    showing.current.goTo(at);
    // Said here, once the page that draws it is drawn: what was said on the page left goes with it.
    const message = draft.problems[problemId(at)];
    if (message) after(() => announce(`Inte sparat. ${message}`, 'assertive'));
  }, [draft.pending, draft.point]);
  /** The page of the entrance that draws a problem's field. */
  const whereIs = (at: ProblemAt) => {
    if (!onAPage(at)) return entranceHref(slug);
    const page = draft.document ? pageByKey(draft.document, at.kind === 'page' ? at.key : at.page) : undefined;
    return page ? pageEditorHref(slug, page.slug, { block: at.kind === 'entry' ? at.id : null }) : entranceHref(slug);
  };
  const save = async (): Promise<boolean> => {
    const outcome = await draft.save();
    if (outcome.kind === 'saved') {
      said('Ändringarna är sparade i utkastet.');
      after(() => title.current?.focus());
      return true;
    }
    if (outcome.kind === 'problems') {
      const first = outcome.found.find(p => handles(p.at)) ?? outcome.found[0]!;
      if (handles(first.at)) {
        announce(`Inte sparat. ${first.message}`, 'assertive');
        goTo(first.at);
      } else {
        // Shown, and said, on the page of the entrance that draws it.
        draft.point(first.at);
        navigate(whereIs(first.at));
      }
      return false;
    }
    if (outcome.kind === 'refused') after(() => document.getElementById(SAVE_PROBLEM_ID)?.focus());
    return false;
  };
  const undo = () => {
    draft.letGo();
    setUndoing(false);
    announce('Ändringarna är ångrade. Ingången visas som den är sparad.');
    after(() => title.current?.focus());
  };
  const stopped = !!draft.conflict;
  return {
    save,
    status: draft.dirty ? <Badge variant="warning" label="Osparade ändringar" /> : null,
    actions: draft.dirty ? (
      <>
        <Button
          variant="secondary"
          label="Ångra ändringar"
          isDisabled={draft.saving}
          onClick={() => setUndoing(true)}
        />
        <Button
          variant="primary"
          label="Spara ändringar"
          isLoading={draft.saving}
          isDisabled={stopped}
          tooltip={stopped ? STOPPED : undefined}
          onClick={() => void save()}
        />
      </>
    ) : null,
    trouble: (
      <>
        <DraftTrouble draft={draft} unsaved={draft.dirty} />
        {draft.saveProblem && (
          <Text as="p" role="alert" color="accent" id={SAVE_PROBLEM_ID} tabIndex={-1}>
            {draft.saveProblem}
          </Text>
        )}
      </>
    ),
    dialogs: (
      <>
        <AlertDialog
          isOpen={undoing}
          onOpenChange={setUndoing}
          title="Ångra ändringarna?"
          description="Det du har ändrat sedan du sparade senast tas bort, och ingången visas som den är sparad."
          actionLabel="Ångra ändringar"
          cancelLabel="Avbryt"
          onAction={undo}
        />
        <LeaveDialog
          to={leaving}
          isSaving={draft.saving}
          onStay={() => setLeaving(null)}
          onLetGo={() => {
            const to = leaving;
            setLeaving(null);
            draft.letGo();
            if (to) navigate(to);
          }}
          onSave={async () => {
            const to = leaving;
            const done = await save();
            setLeaving(null);
            if (done && to) navigate(to);
          }}
        />
      </>
    ),
  };
}

/**
 * The question before an entrance's editing is left with something unsaved: save and go on, go on and let the changes
 * go, or stay. Closing it is staying, and gives the focus back to the link that was pressed.
 */
function LeaveDialog({
  to,
  isSaving,
  onStay,
  onLetGo,
  onSave,
}: {
  to: string | null;
  isSaving: boolean;
  onStay: () => void;
  onLetGo: () => void;
  onSave: () => void;
}) {
  return (
    <Dialog
      isOpen={!!to}
      onOpenChange={open => {
        if (!open) onStay();
      }}
      width={520}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title="Spara ändringarna?"
            subtitle="Du har ändrat ingången utan att spara. Det du inte sparar försvinner när du går härifrån."
            onOpenChange={open => {
              if (!open) onStay();
            }}
            hasDivider={false}
          />
        }
        error={null}
        secondary={<Button variant="ghost" label="Stanna kvar" onClick={onStay} />}
        primary={
          <HStack gap={2} wrap="wrap">
            <Button variant="secondary" label="Gå vidare utan att spara" isDisabled={isSaving} onClick={onLetGo} />
            <Button variant="primary" label="Spara och gå vidare" isLoading={isSaving} onClick={() => void onSave()} />
          </HStack>
        }
      >
        <Text>Vill du spara dina ändringar innan du går vidare?</Text>
      </DialogFrame>
    </Dialog>
  );
}
