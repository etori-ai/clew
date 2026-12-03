import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import {
  TOOL_POLL_MS,
  TOOL_RUN_LIMIT_MS,
  isToolDocuments,
  toolValueProblems,
  type ToolDeclaration,
  type ToolFailureCode,
  type ToolResult,
  type ToolValues,
} from '@clew/contracts/tools';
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
  firstProblem,
  keptDrafts,
  failureWords,
  savedLine,
  toolValues,
  type ToolDraft,
} from '../tool-run';
import { Shell } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame, type WayBackTarget } from '../components/shell/page-frame';
import { ContentSkeleton } from '../components/shell/loading';
import { ToolForm, focusToolField } from '../components/tools/tool-form';
import { ToolResultBody } from '../components/tools/tool-result';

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
/** A table in the result's panel is too narrow for its columns and is drawn as its list; in the column, from this width. */
const TABLE_IN_PANEL = '(max-width: 0px)';
const TABLE_IN_COLUMN = '(min-width: 1010px)';

/**
 * Where a run is (D166 item 8): nothing pressed yet; the press on its way; `running` in the source, asked about every
 * two seconds from `since` until the contract's limit; ended `done` and its result being read; its result on the page;
 * `failed` by the protocol's code; not answered within the limit (`silent`); its result erased before it was read; or
 * a start or a read that failed, with the same press to try again where there is one.
 */
type RunState =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'running'; run: string; since: number }
  | { phase: 'reading'; run: string }
  | { phase: 'done'; run: string; result: ToolResult }
  | { phase: 'failed'; code: ToolFailureCode }
  | { phase: 'silent' }
  | { phase: 'erased' }
  | { phase: 'error'; message: string; retry: (() => void) | null };
const busy = (run: RunState) => run.phase === 'starting' || run.phase === 'running' || run.phase === 'reading';

/**
 * A tool of a connected system as its own page (D164, D166; canvas boards 1 to 5 and 20), at `/tools/<connector>/<ref>`
 * (`toolPagePath`), with `from` the page it was opened from as its way back (an entrance, a guidance page), whose row
 * under Verktyg the rail marks. The page is drawn from the tool's declaration alone, with no code for any one tool.
 * A tool the person may not run and one that does not exist are the same page, "Verktyget finns inte", and are never
 * told apart (D23). The assistant reads nothing on it (D166 item 6): "Fråga AI" starts a new question.
 */
export function SourceToolPage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const short = useMediaQuery(shortQuery);
  const { connector = '', tool = '' } = useParams<{ connector: string; tool: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  // Back, or the way back, gives the focus to the card or the link that opened the tool (2.4.3), as from a view's page.
  useShownForTheWayBack(location.pathname + location.search);
  const from = insideClew(search.get('from'));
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
  // A tool is a row under Verktyg as an entrance is (D165 item 8): the entrance it was opened from is marked.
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
        <ToolRun key={`${connector}/${tool}`} page={page} connector={connector} tool={tool} back={back} />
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
 * - The form (`ToolForm`) is checked with the contract's own `toolValueProblems` when "Kör" is pressed: each problem at
 *   its field, the focus on the first field with one, and a second press with the same problems says the first aloud.
 *   A refusal by the source that names fields is drawn the same way; one that names none stands under the title.
 * - A press is one run (D166 item 7): its operation id is made for the press and sent again only by "Försök igen" of a
 *   start that got no answer. A tool published again since the form was drawn answers 409 with its new declaration: the
 *   page says so under the title and draws the new form, keeping what the person filled in where a field is the same.
 * - A run that does not end within the start is asked about every `TOOL_POLL_MS`, said once while it runs and for at
 *   most `TOOL_RUN_LIMIT_MS`; then the page says that the tool did not answer. A failed run says why by its code.
 * - The result's heading takes the focus when it arrives. A text or a value of a tool that is not kept is released as
 *   soon as it is drawn; a document when the person presses "Kör" or "Börja om" again or leaves the page (D166 item 9),
 *   never for a kept tool. What was filled in stays, so the person may change it and run again.
 * - Beside the form (from `paneBesideQuery`) the result has a panel of its own, as the board draws the document beside
 *   the mailing; narrower, it is a section of the column under the form. "Om verktyget" says what the tool answers,
 *   whether a model is used and what is saved.
 *
 * Nothing of the values or the result is in the address, the browser's storage or a cache that outlives the page: the
 * form and the run are this component's state, and a document's bytes are let go of with it (`toolDocumentQuery`).
 */
function ToolRun({
  page,
  connector,
  tool,
  back,
}: {
  page: ToolPage;
  connector: string;
  tool: string;
  back: WayBackTarget | null;
}) {
  const mobile = useMediaQuery(mobileQuery);
  const short = useMediaQuery(shortQuery);
  const beside = useMediaQuery(paneBesideQuery) && !short;
  const announce = useAnnounce();
  const source = page.source;
  const [declaration, setDeclaration] = useState<ToolDeclaration>(page.declaration);
  const [drafts, setDrafts] = useState<Record<string, ToolDraft>>(() => emptyDrafts(page.declaration));
  const [attempted, setAttempted] = useState(false);
  // What the source refused, at the field it named: shown until the field is changed.
  const [refusedAt, setRefusedAt] = useState<ReadonlyMap<string, string>>(new Map());
  // Under the title: the tool has changed, or the source refused the values without naming a field.
  const [notice, setNotice] = useState<{ kind: 'changed' } | { kind: 'refused'; message: string } | null>(null);
  const [run, setRun] = useState<RunState>({ phase: 'idle' });
  const form = useRef<HTMLDivElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  usePageTitle(declaration.name);

  const values = toolValues(declaration, drafts);
  const problems = new Map<string, string>(
    attempted ? toolValueProblems(declaration, values).map(p => [p.name, p.message]) : [],
  );
  for (const [name, message] of refusedAt) if (!problems.has(name)) problems.set(name, message);

  // A document of a tool that is not kept, held on the page until it is let go of (D166 item 9): its run.
  const held = useRef<string | null>(null);
  const releaseHeld = () => {
    if (held.current) api.tools.release(connector, held.current);
    held.current = null;
  };
  // Left: the route changes (the component goes) or the page is hidden for good or for the back-forward cache.
  useEffect(() => {
    const hide = () => releaseHeld();
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('pagehide', hide);
      releaseHeld();
    };
  }, []);

  // The result is on the page: its heading takes the focus, and a text or a value not kept is released (D166 item 9).
  const released = useRef<string | null>(null);
  useEffect(() => {
    if (run.phase !== 'done') return;
    resultHeading.current?.focus();
    if (declaration.kept) return;
    if (isToolDocuments(run.result)) held.current = run.run;
    else if (released.current !== run.run) {
      released.current = run.run;
      api.tools.release(connector, run.run);
    }
  }, [run]);

  // A run in the source is asked about until it ends, at most every `TOOL_POLL_MS` and for `TOOL_RUN_LIMIT_MS`.
  const running = run.phase === 'running' ? run : null;
  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const ask = async () => {
      if (Date.now() - running.since >= TOOL_RUN_LIMIT_MS) {
        setRun({ phase: 'silent' });
        announce(`${source} svarade inte i tid.`, 'assertive');
        return;
      }
      try {
        const state = await api.tools.state(connector, running.run, controller.signal);
        if (controller.signal.aborted) return;
        if (state.state === 'done') return void readResult(running.run);
        if (state.state === 'failed') return void ended({ phase: 'failed', code: state.code });
      } catch (error) {
        if (controller.signal.aborted) return;
        // A run the source no longer knows is not coming back; anything else is asked again until the limit.
        if (error instanceof ApiError && error.status === 404) return void ended({ phase: 'failed', code: 'unknown' });
      }
      timer = window.setTimeout(() => void ask(), TOOL_POLL_MS);
    };
    timer = window.setTimeout(() => void ask(), TOOL_POLL_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [running?.run]);

  /** A run has ended without a result: the page says why, aloud too. */
  const ended = (state: Extract<RunState, { phase: 'failed' }>) => {
    setRun(state);
    announce(`Verktyget kunde inte köras. ${failureWords(state.code, source)}`, 'assertive');
  };
  /** The result of a run that has ended, read once; erased already, the page says so. */
  const readResult = async (ref: string) => {
    setRun({ phase: 'reading', run: ref });
    try {
      const result = await api.tools.result(connector, tool, ref);
      setRun({ phase: 'done', run: ref, result });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setRun({ phase: 'erased' });
        announce('Resultatet är raderat.');
        return;
      }
      const message = errorMessage(error, 'Resultatet kunde inte hämtas.');
      setRun({ phase: 'error', message, retry: () => void readResult(ref) });
      announce(message, 'assertive');
    }
  };
  /** What a start answered with the run (D166 item 8). */
  const started = (answer: ToolRunStarted) => {
    if (answer.state === 'done') setRun({ phase: 'done', run: answer.run, result: answer.result });
    else if (answer.state === 'failed') ended({ phase: 'failed', code: answer.code });
    else {
      setRun({ phase: 'running', run: answer.run, since: Date.now() });
      // Said once, while the run is going; the questions after it say nothing.
      announce(`Verktyget körs i ${source}.`);
    }
  };
  /**
   * A start, with the values, the version and the operation id of one press. "Försök igen" after a start that got no
   * answer sends the same three, so the source runs the press once (D166 item 7).
   */
  const send = async (press: { values: ToolValues; version: string; operationId: string }) => {
    setRun({ phase: 'starting' });
    try {
      const answer = await api.tools.start(connector, tool, press);
      if (answer.kind === 'started') return started(answer.started);
      setRun({ phase: 'idle' });
      if (answer.kind === 'changed') {
        const next = answer.changed.declaration;
        setDrafts(current => keptDrafts(next, declaration, current));
        setDeclaration(next);
        setAttempted(false);
        setRefusedAt(new Map());
        setNotice({ kind: 'changed' });
        announce('Verktyget har ändrats sedan formuläret visades. Kontrollera uppgifterna och kör igen.', 'assertive');
        return;
      }
      // A refusal that names a field of the form is drawn at it; one that names none of them stands under the title.
      const fields = (answer.refused.fields ?? []).filter(f => declaration.fields.some(d => d.name === f.name));
      const first = declaration.fields.find(f => fields.some(p => p.name === f.name))?.name;
      if (first) {
        setRefusedAt(new Map(fields.map(f => [f.name, f.message])));
        requestAnimationFrame(() => focusToolField(form.current, first));
        return;
      }
      setNotice({ kind: 'refused', message: answer.refused.error });
      announce(answer.refused.error, 'assertive');
    } catch (error) {
      const gone = error instanceof ApiError && error.status === 404;
      const message = gone
        ? 'Verktyget finns inte längre, eller så har du inte längre tillgång till det.'
        : errorMessage(error, 'Verktyget kunde inte startas.');
      setRun({ phase: 'error', message, retry: gone ? null : () => void send(press) });
      announce(message, 'assertive');
    }
  };
  /** "Kör": the form checked as the contract checks it, then one press. */
  const press = () => {
    if (busy(run)) return;
    const found = new Map(toolValueProblems(declaration, values).map(p => [p.name, p.message]));
    const first = firstProblem(declaration, found);
    setAttempted(true);
    setRefusedAt(new Map());
    if (first) {
      // The fields say their own problems as they appear; a second press with the same problems says the first aloud.
      if (attempted) announce(found.get(first)!, 'assertive');
      requestAnimationFrame(() => focusToolField(form.current, first));
      return;
    }
    setNotice(null);
    releaseHeld();
    void send({ values, version: declaration.version, operationId: crypto.randomUUID() });
  };
  /** "Börja om": the form empty and the result gone, a document let go of. */
  const restart = () => {
    releaseHeld();
    setDrafts(emptyDrafts(declaration));
    setAttempted(false);
    setRefusedAt(new Map());
    setNotice(null);
    setRun({ phase: 'idle' });
    announce('Formuläret är tömt.');
  };
  const change = (name: string, draft: ToolDraft) => {
    setDrafts(current => ({ ...current, [name]: draft }));
    if (refusedAt.has(name)) setRefusedAt(current => new Map([...current].filter(([field]) => field !== name)));
  };

  const result = (
    <ResultArea
      run={run}
      declaration={declaration}
      tool={{ connector, ref: tool, source }}
      headingRef={resultHeading}
      tableQuery={beside ? TABLE_IN_PANEL : TABLE_IN_COLUMN}
    />
  );
  const facts = (
    <VStack as="section" gap={4} aria-labelledby="verktyg-om">
      <Heading level={2} id="verktyg-om">
        Om verktyget
      </Heading>
      <MetadataList columns="single">
        <MetadataListItem label="Du får">{answerWords(declaration.answer)}</MetadataListItem>
        {declaration.model && (
          <MetadataListItem label="AI-modell">Ett av verktygets steg använder en AI-modell.</MetadataListItem>
        )}
        <MetadataListItem label="Sparas">{savedLine(declaration, source)}</MetadataListItem>
      </MetadataList>
    </VStack>
  );
  const below =
    notice?.kind === 'changed' ? (
      <StatusNotice
        kind="needs-you"
        title="Verktyget har ändrats sedan formuläret visades"
        description="Det du fyllt i finns kvar i de fält som är desamma. Kontrollera uppgifterna och kör igen."
      />
    ) : notice?.kind === 'refused' ? (
      <StatusNotice kind="failed" title={notice.message} />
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
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button variant="ghost" label="Börja om" isDisabled={busy(run)} onClick={restart} />
          <Button variant="primary" label="Kör" isLoading={busy(run)} onClick={press} />
        </HStack>
      }
      below={below}
      label={declaration.name}
      scrollTabStop
      end={
        beside ? (
          <LayoutPanel width={RESULT_WIDTH} padding={6} hasDivider isScrollable role="complementary" label="Resultat">
            {result}
          </LayoutPanel>
        ) : undefined
      }
    >
      <VStack gap={SECTION_GAP} maxWidth={READING_COLUMN}>
        <VStack ref={form}>
          <ToolForm declaration={declaration} drafts={drafts} onChange={change} problems={problems} mobile={mobile} />
        </VStack>
        {facts}
        {/* Narrower, the result follows the form in the column, once there is something to say of it. */}
        {!beside && run.phase !== 'idle' && result}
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
  tableQuery: string;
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
          tableQuery={tableQuery}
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
          description={`${tool.source} gav inget svar inom ${Math.round(TOOL_RUN_LIMIT_MS / 60_000)} minuter. Resultatet visas inte här.`}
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
          {...(run.retry ? { action: { label: 'Försök igen', clickAction: run.retry } } : {})}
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
