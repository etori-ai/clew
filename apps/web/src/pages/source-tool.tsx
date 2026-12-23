import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import {
  TOOL_CALL_MS,
  TOOL_POLL_MS,
  TOOL_RUN_LIMIT_MS,
  isToolDocuments,
  toolValueProblems,
  type ToolDeclaration,
  type ToolFailureCode,
  type ToolProgress,
  type ToolResult,
  type ToolValues,
} from '@clew/contracts/tools';
import { handedToken, letGoOf, peekHanded } from '../tool-prefill';
import type { ToolPage, ToolRunStarted } from '@clew/contracts/tools-api';
import {
  Button,
  EmptyState,
  Heading,
  HStack,
  LayoutPanel,
  MetadataList,
  MetadataListItem,
  READING_COLUMN,
  SECTION_GAP,
  StatusNotice,
  Text,
  VStack,
  useAnnounce,
  useMediaQuery,
} from '@clew/ui';
import { ApiError, api } from '../api';
import { areasQuery, entrancePageQuery, entrancesQuery, toolPageQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { mobileQuery, paneBesideQuery, shortQuery } from '../media';
import { insideClew, originOf } from '../person-address';
import { useShownForTheWayBack } from '../way-back';
import { entranceOf, entranceOrigin, entrancePageOf, guidanceOrigin } from '../entrance-address';
import {
  answerWords,
  emptyDrafts,
  failureWords,
  filesLine,
  firstProblem,
  isNewStep,
  keptDrafts,
  needsFile,
  progressOf,
  progressSaid,
  saying,
  PROGRESS_SAID_MS,
  type Saying,
  type SayingEvent,
  problemsWords,
  refusalPlaces,
  savedLine,
  toolDrafts,
  toolValues,
  type ToolDraft,
} from '../tool-run';
import { Shell } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame, type WayBackTarget } from '../components/shell/page-frame';
import { ContentSkeleton } from '../components/shell/loading';
import { ToolForm, focusToolField } from '../components/tools/tool-form';
import { RunProgress, ToolResultBody } from '../components/tools/tool-result';
import { NEVER } from '../components/views/panel';

/** The heading a page arrived at from a link sends the focus to. */
const TITLE_ID = 'verktyg-rubrik';
const MISSING_TITLE = 'Verktyget finns inte';
const FAILED_TITLE = 'Verktyget kunde inte läsas';
/**
 * The result's panel beside the form (canvas board 1, "A tool: the form and its document"): the board's 540 px, which
 * holds an A4 page in the reader at its width. It stands beside the form where the assistant's pane would
 * (`paneBesideQuery`) and the screen is tall enough; narrower, the result is a section of the column under the form.
 */
const RESULT_WIDTH = 540;
/**
 * How long the browser waits for one request of a run (a start, a question about it, its result) before it takes it as
 * unanswered: twice the server's own bound on a call to the source (`TOOL_CALL_MS`), so a connection that hangs never
 * holds the page.
 */
const REQUEST_MS = 2 * TOOL_CALL_MS;
const LIMIT_MINUTES = Math.round(TOOL_RUN_LIMIT_MS / 60_000);
/** What the page says, under its title and aloud, of a form the assistant filled in (D176 item 3). */
const PREFILLED_TITLE = 'Assistenten har fyllt i formuläret';
const PREFILLED_DESCRIPTION = 'Kontrollera uppgifterna. Inget körs förrän du trycker på Kör.';
/**
 * What the assistant filled in for this tool, handed over in memory (D176 item 3, `tool-prefill.ts`): the router's state
 * carries a token, and the values are read under it while the page draws and let go of once it has been drawn, so
 * StrictMode's second initialiser reads them too and nothing finds them afterwards. The page holds them until its form
 * is drawn from them (the declaration may be read after a retry). After a reload, or Back to a page whose values were
 * taken, the token finds nothing and the form starts empty.
 */
function useHanded(
  state: unknown,
  connector: string,
  tool: string,
): { token: string | null; values: ToolValues | undefined } {
  const token = handedToken(state);
  const [held, setHeld] = useState(() => ({ token, values: peekHanded(token, connector, tool) }));
  let current = held;
  // Another press's token while the page stands (the page opened again with other values): read anew.
  if (held.token !== token) {
    current = { token, values: peekHanded(token, connector, tool) };
    setHeld(current);
  }
  useEffect(() => letGoOf(token), [token]);
  return current;
}
/** A request the browser stopped waiting for. */
class Unanswered extends Error {}
/** `promise`, or `Unanswered` once `ms` have passed without its answer. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Unanswered()), ms);
    }),
  ]).finally(() => window.clearTimeout(timer));
}
/**
 * Whether a start that failed may be sent again as the same press (D179 item 7): only when it may have reached the
 * source without its answer reaching the page (no answer, or the server's 5xx). A refusal by Clew or the source (a 4xx:
 * a 403, a 409 that is no changed tool, a 400 that could not be read) is an answer, and the same press would get it
 * again.
 */
const sentAgain = (error: unknown) => !(error instanceof ApiError) || error.status >= 500;

/** What "Försök igen" does: the same press again, or the result read again. */
type Retry = { kind: 'start' | 'read'; again: () => void };
/**
 * Where a run is (D179 item 8): nothing pressed yet; the press on its way; `running` in the source, asked about every
 * two seconds until the contract's limit; ended `done` and its result being read; its result on the page; `failed` by
 * the protocol's code; not answered within the limit (`silent`); its result erased before it was read; or a start or a
 * read that failed, with "Försök igen" where the same request may be made again.
 */
type RunState =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'running'; run: string; progress?: ToolProgress | undefined }
  | { phase: 'reading'; run: string }
  | { phase: 'done'; run: string; result: ToolResult }
  | { phase: 'failed'; code: ToolFailureCode }
  | { phase: 'silent' }
  | { phase: 'erased' }
  | { phase: 'error'; message: string; retry: Retry | null };
/** One press: what a start sends, and sends again unchanged with "Försök igen". */
type Press = { values: ToolValues; version: string; operationId: string };
const busy = (run: RunState) => run.phase === 'starting' || run.phase === 'running' || run.phase === 'reading';

/**
 * A tool of a connected system as its own page (D175, D179; canvas boards 1 to 5 and 20), at `/tools/<connector>/<ref>`
 * (`toolPagePath`), with `from` the page it was opened from as its way back (an entrance, a guidance page), whose row
 * under Verktyg the rail marks. The page is drawn from the tool's declaration alone, with no code for any one tool.
 * A tool the person may not run and one that does not exist are the same page, "Verktyget finns inte", and are never
 * told apart (D23). The assistant reads nothing on it (D179 item 6): "Fråga AI" starts a new question. An answer that
 * prepared the tool's start opens it with the form filled in (D176 item 3, `useHanded`), and `from` leads back to the
 * conversation or the page the question was asked on.
 */
export function SourceToolPage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const short = useMediaQuery(shortQuery);
  const { connector = '', tool = '' } = useParams<{ connector: string; tool: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  // Back, or the way back, gives the focus to the card or the link that opened the tool (2.4.3), as from a view's page.
  useShownForTheWayBack(location.pathname + location.search);
  const from = insideClew(search.get('from'));
  // What the assistant filled in, when an answer's card opened the page (D176 item 3): never in the address.
  const handed = useHanded(location.state, connector, tool);
  // The way back names the place it leads to: a tool's row of the menu, an entrance, a guidance page, else "Tillbaka".
  const menu = useQuery(areasQuery).data?.menu;
  const entrances = useQuery({ ...entrancesQuery, enabled: !!entranceOf(from) }).data;
  const guided = entrancePageOf(from);
  const guidance = useQuery({
    ...entrancePageQuery(guided?.entrance ?? '', guided?.page ?? ''),
    enabled: !!guided,
  }).data;
  const back: WayBackTarget | null = from
    ? (originOf(from, menu) ??
      entranceOrigin(from, entrances) ??
      guidanceOrigin(from, guidance) ?? { label: 'Tillbaka', href: from })
    : null;
  // A tool is a row under Verktyg as an entrance is (D178 item 8): the entrance it was opened from is marked.
  const entrance = entranceOf(from) ?? guided?.entrance ?? null;
  const nav = useNav({
    current: entrance ? { surface: 'verktyg', view: null, entrance } : { surface: 'verktyg', view: null },
    admin,
    manager: user.role === 'manager',
  });
  const pageQ = useQuery(toolPageQuery(connector, tool));
  const missing = pageQ.isError && pageQ.error instanceof ApiError && pageQ.error.status === 404;
  const page = missing ? undefined : pageQ.data;
  const failed = !missing && pageQ.isError && !page;
  usePageTitle(page ? null : missing ? MISSING_TITLE : failed ? FAILED_TITLE : null);
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      {page ? (
        <ToolRun
          // A new hand-over draws the form anew from what it holds.
          key={`${connector}/${tool}${handed.values ? `/${handed.token}` : ''}`}
          page={page}
          connector={connector}
          tool={tool}
          back={back}
          handed={handed.values}
        />
      ) : (
        <PageFrame ask={{ none: 'tool' }} back={missing ? null : back}>
          {missing ? (
            <EmptyState
              headingLevel={1}
              title={MISSING_TITLE}
              description="Det finns inget sådant verktyg som du får köra, eller så har du inte längre tillgång till det."
              actions={
                back ? <Button label={back.label} href={back.href} /> : <Button label="Till startsidan" href="/" />
              }
            />
          ) : failed ? (
            <VStack gap={3}>
              <Heading level={1}>{FAILED_TITLE}</Heading>
              <Text as="p" role="alert">
                {errorMessage(pageQ.error, 'Tjänsten kunde inte nås. Försök igen.')}
              </Text>
              <HStack>
                <Button
                  size="sm"
                  variant="secondary"
                  label="Försök igen"
                  isLoading={pageQ.isFetching}
                  onClick={() => void pageQ.refetch()}
                />
              </HStack>
            </VStack>
          ) : (
            <ContentSkeleton name="Verktyg" label="Hämtar verktyget …" rows={4} />
          )}
        </PageFrame>
      )}
    </Shell>
  );
}

/**
 * The tool once its declaration is read: the form, the press and the run, and its result.
 *
 * - The title is the tool's name with what it is for under it; the source's name stands after the way back. "Kör" is
 *   the page's one primary action, at the end of the title's line (on a phone under it), with "Börja om" before it.
 * - The form (`ToolForm`) is checked with the contract's own `toolValueProblems` when "Kör" is pressed, and a date or a
 *   number holding text it did not take counts as a problem too, so a press never sends a value the field no longer
 *   shows. Each problem stands at its field, the focus goes to the first, and every press with problems says how many.
 *   A refusal by the source is drawn at the fields it names; what it names that is no field of the form (a file slot,
 *   by its label, or a name the form does not have) stands in its notice under the title, never left out.
 * - A press is one run (D179 item 7): its operation id is made for the press, and "Försök igen" sends the same press
 *   only after a start that may have reached the source without its answer reaching the page, and only while the form
 *   is unchanged. A tool published again since the form was drawn answers 409 with its new declaration: the page says so
 *   under the title and draws the new form, keeping what the person filled in where a field is the same.
 * - A run that does not end within the start is asked about every `TOOL_POLL_MS`, said once while it runs, until
 *   `TOOL_RUN_LIMIT_MS` on a timer of its own; then the page says that the tool did not answer. Each request is bounded
 *   (`REQUEST_MS`). A failed run says why by its code. Where the source says how far a run has come (D179, amended
 *   2026-12-03), the notice holds a progress indicator and one line (`RunProgress`), and a new step is said politely, at
 *   most once every five seconds; nothing of it is kept.
 * - The result's heading takes the focus when it arrives, if the focus is still on "Kör" or nowhere; otherwise the
 *   result's arrival is said and the focus stays where the person put it.
 * - A run that is not kept is released (D179 item 9): a text or a value once drawn; a document when "Kör" or "Börja om"
 *   is pressed again or the page is left; a failed or unanswered run at once; and, once the page is gone, a run whose
 *   start or result answers then, unsaid. Never for a kept tool.
 * - A tool that needs a file is drawn with its facts and no form: files are not handed in here yet. One whose files are
 *   optional runs without them, and "Om verktyget" says that a file can be handed in at the source.
 * - Beside the form (from `paneBesideQuery`) the result has a panel of its own, as the board draws the document beside
 *   the mailing; narrower, it is a section of the column under the form.
 * - Opened from an answer that prepared the start (D176 item 3), the form starts from what the assistant filled in,
 *   where it fits the declaration read here (`toolDrafts`); a notice under the title says so, and it is said once. It
 *   goes when a press starts a run, when "Börja om" empties the form, or when another notice takes its place. Nothing
 *   runs before the person's press, and no file is ever handed in for them.
 *
 * Nothing of the values or the result is in the address, the browser's storage or a cache that outlives the page: the
 * form and the run are this component's state, and a document's bytes are let go of with it (`toolDocumentQuery`).
 */
function ToolRun({
  page,
  connector,
  tool,
  back,
  handed,
}: {
  page: ToolPage;
  connector: string;
  tool: string;
  back: WayBackTarget | null;
  /** What the assistant filled in for this start (D176 item 3), checked against the declaration read here. */
  handed?: ToolValues | undefined;
}) {
  const mobile = useMediaQuery(mobileQuery);
  const short = useMediaQuery(shortQuery);
  const beside = useMediaQuery(paneBesideQuery) && !short;
  const announce = useAnnounce();
  const source = page.source;
  // The form as it starts: empty, or from what the assistant filled in where it fits the form read here (`toolDrafts`).
  // Filled is true only when something did fit, on a form that is drawn: a tool that needs a file has none.
  const [first] = useState(() => {
    const drafts = handed ? toolDrafts(page.declaration, handed) : emptyDrafts(page.declaration);
    const filled =
      !!handed && !needsFile(page.declaration) && Object.keys(toolValues(page.declaration, drafts)).length > 0;
    return { drafts, filled };
  });
  const [declaration, setDeclaration] = useState<ToolDeclaration>(page.declaration);
  const [drafts, setDrafts] = useState<Record<string, ToolDraft>>(first.drafts);
  // A date's or a number's typed text the field did not take, by the field's name: the field's problem while it stands.
  const [entryErrors, setEntryErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [attempted, setAttempted] = useState(false);
  // What the source refused, at the field it named: shown until the field is changed.
  const [refusedAt, setRefusedAt] = useState<ReadonlyMap<string, string>>(new Map());
  // Under the title: the assistant filled in the form (until a press starts a run, "Börja om" empties it, or another
  // notice takes its place), the tool has changed, or the source refused the values, with what it named that is no
  // field here.
  const [notice, setNotice] = useState<
    { kind: 'prefilled' } | { kind: 'changed' } | { kind: 'refused'; message: string; lines: string[] } | null
  >(first.filled ? { kind: 'prefilled' } : null);
  const [run, setRun] = useState<RunState>({ phase: 'idle' });
  const form = useRef<HTMLDivElement>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  usePageTitle(declaration.name);
  const blocked = needsFile(declaration);

  const values = toolValues(declaration, drafts);
  /** Every field's problem: the contract's, and a field's own typed text it did not take in its place. */
  const problemsNow = () => {
    const found = new Map(toolValueProblems(declaration, values).map(p => [p.name, p.message] as const));
    for (const [name, message] of entryErrors) found.set(name, message);
    return found;
  };
  const problems = attempted ? problemsNow() : new Map(entryErrors);
  for (const [name, message] of refusedAt) if (!problems.has(name)) problems.set(name, message);

  // The page's life: what answers after it is gone is let go of and says nothing.
  const alive = useRef(true);
  // Read by what answers after a render: whether the tool keeps its runs, as the declaration says now.
  const kept = useRef(declaration.kept);
  kept.current = declaration.kept;
  // The page's run that is not released yet (D179 item 9), and whether it is a document on the page.
  const open = useRef<{ run: string; document: boolean } | null>(null);
  const released = useRef(new Set<string>());
  /** Lets the source erase a run that is not kept, once. */
  const release = (ref: string) => {
    if (open.current?.run === ref) open.current = null;
    if (kept.current || released.current.has(ref)) return;
    released.current.add(ref);
    api.tools.release(connector, ref);
  };
  // Each press and each read of a result is numbered: an answer to one that is no longer the latest is not drawn.
  const turn = useRef(0);
  // A retry is another request for the same operation. The first successful start owns the run.
  const starting = useRef<string | null>(null);
  // The version of the form each run was started from, which a read of its result sends (D179 item 7).
  const startedFrom = useRef(new Map<string, string>());
  // A form the assistant filled in is said once as it arrives (4.1.3): the notice under the title is no live region.
  // The ref outlives StrictMode's second run of the effect, so it is not said twice.
  const prefillSaid = useRef(false);
  useEffect(() => {
    if (!first.filled || prefillSaid.current) return;
    prefillSaid.current = true;
    announce(`${PREFILLED_TITLE}. ${PREFILLED_DESCRIPTION}`);
  }, []);
  useEffect(() => {
    alive.current = true;
    // Hidden for good, the page lets go of its run; kept in the back-forward cache, only of a document on it.
    const hide = (event: PageTransitionEvent) => {
      if (open.current && (!event.persisted || open.current.document)) release(open.current.run);
    };
    window.addEventListener('pagehide', hide);
    return () => {
      alive.current = false;
      window.removeEventListener('pagehide', hide);
      if (open.current) release(open.current.run);
    };
  }, []);

  // The result is on the page. Its heading takes the focus only from where the press left it ("Kör", or nowhere): a
  // person who has moved on keeps their place and hears that it has come. A text or a value is released at once.
  useEffect(() => {
    if (run.phase !== 'done') return;
    const active = document.activeElement;
    if (!active || active === document.body || active === runButton.current) resultHeading.current?.focus();
    else announce('Resultatet är klart.');
    if (isToolDocuments(run.result)) {
      if (open.current?.run === run.run) open.current = { run: run.run, document: true };
    } else release(run.run);
  }, [run]);

  // A run in the source is asked about until it ends, every `TOOL_POLL_MS`. The limit has a timer of its own, so a
  // question that hangs cannot hold the page past it (D179 item 8).
  const running = run.phase === 'running' ? run.run : null;
  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const limit = window.setTimeout(() => {
      controller.abort();
      window.clearTimeout(timer);
      // Not read after this: the source erases a run that is not kept (D179 item 8), and is told it may now.
      release(running);
      setRun({ phase: 'silent' });
      announce(`${source} svarade inte inom ${LIMIT_MINUTES} minuter.`, 'assertive');
    }, TOOL_RUN_LIMIT_MS);
    const ask = async () => {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_MS)]);
        const state = await api.tools.state(connector, running, signal);
        if (controller.signal.aborted) return;
        if (state.state === 'done') return void readResult(running);
        if (state.state === 'failed') return void ended(running, state.code);
        progressed(running, progressOf(state));
      } catch (error) {
        if (controller.signal.aborted) return;
        // A run the source no longer knows is not coming back; anything else is asked again until the limit.
        if (error instanceof ApiError && error.status === 404) return void ended(running, 'unknown');
      }
      timer = window.setTimeout(() => void ask(), TOOL_POLL_MS);
    };
    timer = window.setTimeout(() => void ask(), TOOL_POLL_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(limit);
    };
  }, [running]);

  // How far the run has come, as last drawn, and the saying of its new steps: politely, at most once every
  // `PROGRESS_SAID_MS`, the latest change winning (`saying`), never a question that changed nothing or a step backwards.
  const shown = useRef<ToolProgress | null>(null);
  const said = useRef<Saying>({ quiet: false, waiting: null });
  const quiet = useRef<number | undefined>(undefined);
  const say = (event: SayingEvent) => {
    const next = saying(said.current, event);
    said.current = next.state;
    if (!next.say) return;
    announce(next.say);
    window.clearTimeout(quiet.current);
    quiet.current = window.setTimeout(() => say({ kind: 'quiet-over' }), PROGRESS_SAID_MS);
  };
  /** Nothing of a run's progress is said once it no longer runs, or once the page is gone. */
  const hush = () => {
    window.clearTimeout(quiet.current);
    quiet.current = undefined;
    said.current = { quiet: false, waiting: null };
  };
  useEffect(() => {
    if (run.phase !== 'running') hush();
  }, [run.phase]);
  useEffect(() => hush, []);
  /** A question about the run answered `running`: drawn as it says, and a new step said. */
  const progressed = (ref: string, progress: ToolProgress | undefined) => {
    if (!alive.current) return;
    setRun(current => (current.phase === 'running' && current.run === ref ? { ...current, progress } : current));
    const previous = shown.current;
    shown.current = progress ?? null;
    if (progress && isNewStep(previous, progress)) say({ kind: 'change', text: progressSaid(progress) });
  };
  /** A run has ended without a result: released, and the page says why, aloud too. */
  const ended = (ref: string, code: ToolFailureCode) => {
    release(ref);
    if (!alive.current) return;
    setRun({ phase: 'failed', code });
    announce(`Verktyget kunde inte köras. ${failureWords(code, source)}`, 'assertive');
  };
  /** The result of a run that has ended, read once; erased already, the page says so. */
  const readResult = async (ref: string) => {
    const mine = ++turn.current;
    setRun({ phase: 'reading', run: ref });
    try {
      const answer = await within(api.tools.result(connector, tool, ref, startedFrom.current.get(ref)), REQUEST_MS);
      if (!alive.current) return void release(ref);
      if (turn.current !== mine) return;
      // Published again since the run, whose result no longer fits: let go of, and the form drawn anew, as at a start.
      if (answer.kind === 'changed') {
        release(ref);
        setRun({ phase: 'idle' });
        return formChanged(answer.changed.declaration);
      }
      setRun({ phase: 'done', run: ref, result: answer.result });
    } catch (error) {
      if (!alive.current) return void release(ref);
      if (turn.current !== mine) return;
      if (error instanceof ApiError && error.status === 404) {
        open.current = null;
        setRun({ phase: 'erased' });
        announce('Resultatet är raderat.');
        return;
      }
      const message = errorMessage(error, 'Resultatet kunde inte hämtas.');
      setRun({ phase: 'error', message, retry: { kind: 'read', again: () => void readResult(ref) } });
      announce(message, 'assertive');
    }
  };
  /** What a start answered with the run (D179 item 8). */
  const started = (answer: ToolRunStarted) => {
    open.current = { run: answer.run, document: false };
    if (answer.state === 'done') setRun({ phase: 'done', run: answer.run, result: answer.result });
    else if (answer.state === 'failed') ended(answer.run, answer.code);
    else {
      // The run's start is said once; how far it has come is drawn, and only a new step after it is said.
      const progress = progressOf(answer);
      shown.current = progress ?? null;
      hush();
      setRun({ phase: 'running', run: answer.run, progress });
      announce(`Verktyget körs i ${source}.`);
    }
  };
  /** The tool published again since its form was drawn: the new form, the answers kept by name and kind, and why. */
  const formChanged = (next: ToolDeclaration) => {
    setDrafts(current => keptDrafts(next, declaration, current));
    setDeclaration(next);
    setAttempted(false);
    setEntryErrors(new Map());
    setRefusedAt(new Map());
    setNotice({ kind: 'changed' });
    announce('Verktyget har ändrats sedan formuläret visades. Kontrollera uppgifterna och kör igen.', 'assertive');
  };
  /**
   * A start of one press. "Försök igen" after a start that got no answer sends the same press, so the source runs it
   * once (D179 item 7). An answer that comes after the page is gone, or after a newer press, is not drawn: its run is
   * released when it is not kept, and nothing is said.
   */
  const send = async (press: Press) => {
    const mine = ++turn.current;
    const stale = () => !alive.current || turn.current !== mine;
    starting.current = press.operationId;
    const accept = (answer: ToolRunStarted) => {
      if (!alive.current || starting.current !== press.operationId) {
        if (open.current?.run !== answer.run) release(answer.run);
        return;
      }
      starting.current = null;
      ++turn.current;
      startedFrom.current.set(answer.run, press.version);
      started(answer);
    };
    setRun({ phase: 'starting' });
    const request = api.tools.start(connector, tool, press);
    try {
      const answer = await within(request, REQUEST_MS);
      if (answer.kind === 'started') return accept(answer.started);
      if (stale()) return;
      starting.current = null;
      setRun({ phase: 'idle' });
      if (answer.kind === 'changed') return formChanged(answer.changed.declaration);
      // Drawn at the fields of the form it names; all else it names, and a refusal that names none, in its notice.
      const { atFields, lines } = refusalPlaces(declaration, answer.refused.fields ?? []);
      setRefusedAt(atFields);
      const first = firstProblem(declaration, atFields);
      if (lines.length || !first) {
        setNotice({ kind: 'refused', message: answer.refused.error, lines });
        announce([answer.refused.error, ...lines].join(' '), 'assertive');
      }
      if (first) requestAnimationFrame(() => focusToolField(form.current, first));
    } catch (error) {
      // The timeout stops waiting, not the request. Its run is still ours while the same press can be retried.
      if (error instanceof Unanswered)
        void request.then(
          answer => {
            if (answer.kind === 'started') accept(answer.started);
          },
          () => undefined,
        );
      if (stale()) return;
      const gone = error instanceof ApiError && error.status === 404;
      const retryable = !gone && sentAgain(error);
      if (!retryable) starting.current = null;
      const message = gone
        ? 'Verktyget finns inte längre, eller så har du inte längre tillgång till det.'
        : errorMessage(error, 'Verktyget kunde inte startas.');
      setRun({
        phase: 'error',
        message,
        retry: retryable ? { kind: 'start', again: () => void send(press) } : null,
      });
      announce(message, 'assertive');
    }
  };
  /** "Kör": the form checked as the contract checks it, then one press. */
  const press = () => {
    if (busy(run) || blocked) return;
    const found = problemsNow();
    const first = firstProblem(declaration, found);
    setAttempted(true);
    setRefusedAt(new Map());
    if (first) {
      // Said on every press, by the page itself; the focus takes the person to the first field with one.
      announce(problemsWords(found.size));
      requestAnimationFrame(() => focusToolField(form.current, first));
      return;
    }
    setNotice(null);
    if (open.current) release(open.current.run);
    void send({ values, version: declaration.version, operationId: crypto.randomUUID() });
  };
  /** "Börja om": the form empty and the result gone, a document let go of. */
  const restart = () => {
    if (open.current) release(open.current.run);
    starting.current = null;
    turn.current++;
    setDrafts(emptyDrafts(declaration));
    setEntryErrors(new Map());
    setAttempted(false);
    setRefusedAt(new Map());
    setNotice(null);
    setRun({ phase: 'idle' });
    announce('Formuläret är tömt.');
  };
  /** A start that got no answer is sent again only as it was: once the form is changed, a press is a new run. */
  const forgetPress = () => {
    if (run.phase === 'error' && run.retry?.kind === 'start') starting.current = null;
    setRun(current =>
      current.phase === 'error' && current.retry?.kind === 'start' ? { ...current, retry: null } : current,
    );
  };
  const change = (name: string, draft: ToolDraft) => {
    setDrafts(current => ({ ...current, [name]: draft }));
    if (refusedAt.has(name)) setRefusedAt(current => new Map([...current].filter(([field]) => field !== name)));
    forgetPress();
  };
  const entryError = (name: string, problem: string | null) => {
    setEntryErrors(current => {
      if ((current.get(name) ?? null) === problem) return current;
      const next = new Map(current);
      if (problem) next.set(name, problem);
      else next.delete(name);
      return next;
    });
    forgetPress();
  };

  const result = (
    <ResultArea
      run={run}
      declaration={declaration}
      tool={{ connector, ref: tool, source }}
      headingRef={resultHeading}
      {...(beside ? { tableQuery: NEVER } : {})}
    />
  );
  const files = filesLine(declaration, source);
  const facts = (
    <VStack as="section" gap={4} aria-labelledby="verktyg-om">
      <Heading level={2} id="verktyg-om">
        Om verktyget
      </Heading>
      <MetadataList columns="single">
        <MetadataListItem label="Du får">{answerWords(declaration.answer)}</MetadataListItem>
        {files && <MetadataListItem label="Filer">{files}</MetadataListItem>}
        {declaration.model && (
          <MetadataListItem label="AI-modell">Ett av verktygets steg använder en AI-modell.</MetadataListItem>
        )}
        <MetadataListItem label="Sparas">{savedLine(declaration, source)}</MetadataListItem>
      </MetadataList>
    </VStack>
  );
  const below = blocked ? (
    // A fact of the page, not an error: the tool cannot be run here until files can be handed in.
    <StatusNotice kind="blocked" title="Verktyget behöver en fil, och filer kan inte lämnas här ännu." />
  ) : notice?.kind === 'changed' ? (
    <StatusNotice
      kind="needs-you"
      title="Verktyget har ändrats sedan formuläret visades"
      description="Det du fyllt i finns kvar i de fält som är desamma. Kontrollera uppgifterna och kör igen."
    />
  ) : notice?.kind === 'refused' ? (
    <StatusNotice
      kind="failed"
      title={notice.message}
      {...(notice.lines.length ? { description: notice.lines.join(' ') } : {})}
    />
  ) : notice?.kind === 'prefilled' ? (
    // The person's move: nothing runs before their own press (D179 item 6, D176 item 3).
    <StatusNotice kind="needs-you" title={PREFILLED_TITLE} description={PREFILLED_DESCRIPTION} />
  ) : undefined;
  return (
    <PageFrame
      ask={{ none: 'tool' }}
      back={back}
      trail={
        <Text type="supporting" color="secondary">
          {source}
        </Text>
      }
      title={declaration.name}
      titleId={TITLE_ID}
      meta={declaration.description}
      actions={
        blocked ? undefined : (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button variant="ghost" label="Börja om" isDisabled={busy(run)} onClick={restart} />
            <Button ref={runButton} variant="primary" label="Kör" isLoading={busy(run)} onClick={press} />
          </HStack>
        )
      }
      below={below}
      label={declaration.name}
      scrollTabStop
      end={
        beside && !blocked ? (
          <LayoutPanel width={RESULT_WIDTH} padding={6} hasDivider isScrollable role="complementary" label="Resultat">
            {result}
          </LayoutPanel>
        ) : undefined
      }
    >
      <VStack gap={SECTION_GAP} maxWidth={READING_COLUMN}>
        {!blocked && (
          <VStack ref={form}>
            <ToolForm
              declaration={declaration}
              drafts={drafts}
              onChange={change}
              onEntryError={entryError}
              problems={problems}
              mobile={mobile}
            />
          </VStack>
        )}
        {facts}
        {/* Narrower, the result follows the form in the column, once there is something to say of it. */}
        {!beside && !blocked && run.phase !== 'idle' && result}
      </VStack>
    </PageFrame>
  );
}

/**
 * The result's place: its heading, which takes the focus when the result arrives, and under it what the run is at, the
 * result itself, or why there is none.
 */
function ResultArea({
  run,
  declaration,
  tool,
  headingRef,
  tableQuery,
}: {
  run: RunState;
  declaration: ToolDeclaration;
  tool: { connector: string; ref: string; source: string };
  headingRef: React.Ref<HTMLHeadingElement>;
  /** From which width a table is drawn as one; in the panel, never: its rows are a list. */
  tableQuery?: string;
}) {
  let body: ReactNode;
  switch (run.phase) {
    case 'idle':
      body = (
        <Text as="p" type="supporting">
          Resultatet visas här när verktyget har körts.
        </Text>
      );
      break;
    case 'starting':
      body = <StatusNotice kind="sending" title={`Skickar till ${tool.source} …`} />;
      break;
    case 'running':
      body = (
        <StatusNotice kind="waiting" title={`Verktyget körs i ${tool.source}`}>
          {run.progress && <RunProgress name={declaration.name} progress={run.progress} />}
        </StatusNotice>
      );
      break;
    case 'reading':
      body = <StatusNotice kind="waiting" title={`Verktyget körs i ${tool.source}`} />;
      break;
    case 'done':
      body = (
        <ToolResultBody
          name={declaration.name}
          answer={declaration.answer}
          result={run.result}
          tool={{ ...tool, run: run.run }}
          {...(tableQuery ? { tableQuery } : {})}
        />
      );
      break;
    case 'failed':
      body = (
        <StatusNotice
          kind="failed"
          title="Verktyget kunde inte köras"
          description={failureWords(run.code, tool.source)}
        />
      );
      break;
    case 'silent':
      body = (
        <StatusNotice
          kind="failed"
          title="Verktyget svarade inte"
          description={`${tool.source} gav inget svar inom ${LIMIT_MINUTES} minuter. Resultatet visas inte här.`}
        />
      );
      break;
    case 'erased':
      body = <Text as="p">Resultatet är raderat.</Text>;
      break;
    case 'error':
      body = (
        <StatusNotice
          kind="failed"
          title={run.message}
          {...(run.retry ? { action: { label: 'Försök igen', clickAction: run.retry.again } } : {})}
        />
      );
      break;
  }
  return (
    <VStack as="section" gap={4} aria-labelledby="verktyg-resultat" aria-busy={busy(run) || undefined}>
      <Heading level={2} id="verktyg-resultat" ref={headingRef} tabIndex={-1}>
        Resultat
      </Heading>
      {body}
    </VStack>
  );
}
