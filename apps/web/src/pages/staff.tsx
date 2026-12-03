import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { EntityList, EntityPageSize, EntitySelect, EntitySummary, SessionUser } from '@clew/contracts';
import {
  Button,
  EmptyState,
  FigureRow,
  HStack,
  KeyFigure,
  SECTION_GAP,
  Selector,
  Text,
  TextInput,
  useAnimatedLayout,
  useAnnounce,
  useMediaQuery,
  VStack,
} from '@clew/ui';
import { areasQuery, entityListQuery, entityPagesQuery, entityRowsQuery, entitySummaryQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { mobileQuery } from '../components/shell/shell';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import { RegisterHolding } from '../components/people/register-holding';
import { pageSubject, sourceReads } from '../components/conversation/page-conversation';
import { useEntityAction } from '../entity-actions';
import { fromCardsBeside, fromPersonBeside, insideClew, overlayRedirect, sourceTab } from '../person-address';
import { peopleReadHref } from '../view-address';
import {
  answerOf,
  unitAnswers,
  pageAsked,
  staffPages,
  staffKeys,
  pageSet,
  selectOf,
  silentOf,
  sizeAsked,
  sourcesRead,
  STAFF_PAGE,
  STAFF_PAGE_SIZES,
  STAFF_SIZE,
  staffReads,
  unitPage,
  valueCounts,
  wordsAsked,
  type Answer,
  type UnitPage,
} from './staff-model';
import {
  ALL_TAB,
  AllUnit,
  LensBadge,
  LensUnit,
  PersonalFrame,
  SHOW,
  SilentSources,
  STAFF_UNIT,
  UnitPager,
  type Context,
  type Openers,
  lensHref,
  unitHeadingId,
  usePeopleReads,
} from './staff-parts';

/**
 * Personal at `/staff`. A person, a talk and a work item are each a page (D111 rule 3, D126 rules 1 and 3): an address
 * that drew a person beside the list (`?person=<key>`) or listed their cards (`?cards=<key>`), bookmarked or sent before
 * 2026-11-11, leads to the person's page; one that laid a talk over the list (`?talk=<personId>`) leads to the person's
 * talk tab, with the list as the way back. Each is replaced, so Back returns to where the person was before.
 */
export function StaffPage(props: { user: SessionUser; admin: boolean }) {
  const { pathname, search } = useLocation();
  const list = useQuery({ ...entityListQuery('person'), enabled: new URLSearchParams(search).has('talk') }).data;
  const talk = list?.lenses.find(l => sourceTab(l.page) === 'talk')?.capability;
  const moved =
    fromPersonBeside(pathname, search) ??
    fromCardsBeside(pathname, search) ??
    overlayRedirect(pathname, search, talk ? { talk } : undefined);
  return moved ? <Navigate to={moved} replace /> : <Personal {...props} />;
}

const parseInput = (json: string | null): Record<string, unknown> => {
  try {
    const v: unknown = json ? JSON.parse(json) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
/**
 * A read's page (`/tools/<capability>`) that is about the reader's people (D126 rules 1 and 8): a lens is Personal's tab
 * for it, and a lens's fuller read about one person is that person's page at the lens's tab (`peopleReadHref`), so a
 * tile on Hem, an answer's "Visa allt", the search and an address from before all lead there, replaced in the history.
 * Any other read is its own page (`children`). Nothing is drawn while the reader's people are on their way, so the
 * tool's page does not flash before the person's; someone who manages nobody has no lens and goes straight on.
 */
export function PeopleReadRoute({ user, children }: { user: SessionUser; children: ReactNode }) {
  const { capability = '' } = useParams<{ capability: string }>();
  const [search] = useSearchParams();
  const manager = user.role === 'manager';
  const listQ = useQuery({ ...entityListQuery('person'), enabled: manager });
  const input = search.get('input');
  const view = useMemo(() => ({ capability, input: parseInput(input) }), [capability, input]);
  const reads = usePeopleReads(view, manager);
  if (!manager || listQ.isError) return <>{children}</>;
  if (!reads) return null;
  const href = peopleReadHref(view, reads, insideClew(search.get('from')));
  if (href === undefined) return null;
  return href ? <Navigate replace to={href} /> : <>{children}</>;
}

const ALL_UNITS = '*';
/** How long the words of a search stand still before the server is asked: a name is one request, not one per letter. */
const SEARCH_PAUSE_MS = 250;
/** A value once it has stood still for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
/** A lens's numbers, where its source answered. */
const answered = (summary: EntitySummary | undefined) => (summary?.status === 'ok' ? summary : undefined);
/**
 * What the page draws: the server's answer to one selection with the answers of the sources it shows, and what it was
 * asked with, so the heading, the figures and the rows always say the same list.
 */
interface Drawn {
  list: EntityList;
  answers: Map<string, Answer>;
  show: string | null;
  group: string | undefined;
  words: string;
  size: EntityPageSize;
}

/** The register and its columns share a baseline page set. Paging one unit keeps the other requests mounted. */
function useStaffPages(select: EntitySelect, show: string | null, size: EntityPageSize, words: string) {
  const { pages: requestedPages, ...scope } = select;
  // A bookmark opens directly at its requested pages. Subsequent turns replace the units that moved from that selection.
  const scopeKey = JSON.stringify(scope);
  const [initial, setInitial] = useState<{ scopeKey: string; select: EntitySelect }>({ scopeKey, select });
  const baseline = initial.scopeKey === scopeKey ? initial.select : select;
  if (initial.scopeKey !== scopeKey) setInitial({ scopeKey, select });
  const baseQ = useQuery(entityPagesQuery('person', baseline));
  const base = baseQ.data;
  const initialPages = new Map(baseline.pages?.map(p => [p.group, p.page]));
  const wanted = new Map(requestedPages?.map(p => [p.group, p.page]));
  const requested = (base?.groups ?? []).flatMap(g => {
    const defaultPage = base?.groups.length === 1 ? (scope.page ?? 1) : 1;
    const page = wanted.get(g.id) ?? defaultPage;
    return page === (initialPages.get(g.id) ?? defaultPage) ? [] : [{ group: g.id, page }];
  });
  const unitQs = useQueries({
    queries: requested.map(p => entityPagesQuery('person', { ...scope, pageUnit: p.group, pages: [p] })),
  });
  const replacements = new Map<string, EntityList>();
  unitQs.forEach((q, i) => {
    if (q.data) replacements.set(requested[i]!.group, q.data);
  });
  const ready = !!base && replacements.size === requested.length;
  const combined = ready ? staffPages(base, replacements) : undefined;
  const changedScope = ready && !combined;
  const fullQ = useQuery({ ...entityPagesQuery('person', select), enabled: changedScope });
  useEffect(() => {
    if (changedScope && fullQ.isSuccess && !fullQ.isFetching) setInitial({ scopeKey, select });
  }, [changedScope, fullQ.isSuccess, fullQ.isFetching, scopeKey, select]);
  const fresh = changedScope ? fullQ.data : combined;
  const pageReads = changedScope ? [fullQ] : [baseQ, ...unitQs];
  const failedPage = pageReads.find(q => q.isError);
  const pagesQ = {
    isError: !!failedPage,
    error: failedPage?.error,
    isFetching: pageReads.some(q => q.isFetching),
    refetch: () => Promise.all((failedPage ? pageReads.filter(q => q.isError) : pageReads).map(q => q.refetch())),
  };
  const directory = changedScope ? fresh : base;
  const freshLens = directory?.lenses.find(l => l.capability === show);
  const read = directory && !freshLens ? sourcesRead(directory) : [];
  // One initial batch per column across units. Keep that batch mounted and fetch only each changed unit's new keys.
  const sourceLists = changedScope ? (fresh ? [fresh] : []) : [...(base ? [base] : []), ...replacements.values()];
  const batches = [
    ...new Map(
      sourceLists.map(list => {
        const keys = staffKeys(list);
        return [JSON.stringify(keys), keys] as const;
      }),
    ).values(),
  ];
  const rowsQs = useQueries({ queries: read.flatMap(c => batches.map(keys => entityRowsQuery('person', c, keys))) });
  const freshAnswers = new Map<string, Answer>(
    fresh && freshLens
      ? [[freshLens.capability, fresh.lens ? answerOf(fresh.lens, false) : { status: 'failed' }]]
      : read.map((c, i) => [
          c,
          unitAnswers(rowsQs.slice(i * batches.length, (i + 1) * batches.length).map(q => answerOf(q.data, q.isError))),
        ]),
  );
  // The answer to this selection is drawn once the sources it shows have answered; until then the one before stands,
  // so a step to another page, or another letter, never empties the list. Another tab is another list and waits for
  // its own.
  const complete = !!fresh && [...freshAnswers.values()].every(a => a.status !== 'pending');
  const kept = useRef<Drawn | null>(null);
  if (fresh && complete) kept.current = { list: fresh, answers: freshAnswers, show, group: select.group, words, size };
  const drawn =
    (!changedScope || complete) && kept.current?.show === show && kept.current.group === select.group
      ? kept.current
      : null;
  const list = drawn?.list;
  const allGroups = list?.allGroups ?? directory?.allGroups ?? kept.current?.list.allGroups;
  return { drawn, allGroups, directory, pagesQ, rowsQs };
}

/**
 * Personal (D94, D97; D126 rule 8, board Personal): one register of the people the reader may ask about, its views of
 * the same people as tabs (`PersonalFrame`). Personal knows no feature: what it shows of a person comes from the sources
 * that say their rows are about a person, placed by Clew. "Medarbetare" has the columns an administrator chose, each the
 * field of one source with the source under its label, and "Just nu" with the work items and the fields of the chosen
 * sources that need the reader. A lens's tab (`?show=<capability>`) is that source's view, sorted by need. Each row's
 * name is the link to the person's page (Avatar, name, title); its actions are in its menu, which opens the action
 * dialog (`entity-actions.ts`): nothing is created before the dialog's last button. A source that does not answer is
 * said once, with Försök igen; the rest stands. The search field narrows the rows by name; its words are the page's own
 * and never in its address, which an access log and the browser's history keep, nor in the way back (`from`) a person's
 * page is given: they are a person's name (D100 item 5). A reload, or a visit to a person and back, forgets them.
 *
 * A unit is drawn a page at a time, twenty people unless the reader chooses fifty or a hundred (Astryx's `Pagination`
 * under the unit's people; product owner, 2026-12-02, after a masked directory gave one person 1 701 reports and the
 * page drew every row). Each unit is stepped through on its own, so every unit of the reader stands on the page with
 * its first people and none waits behind the pages of a larger one. The pages are the server's (D161): the browser
 * holds the people it draws and asks each source about them alone. The search, the unit filter and a lens's order are
 * applied by the server to everybody and the pages cut from what they leave, so a search never looks in one page
 * alone; the key figures and a tab's count are the server's numbers over everybody. A unit's page and the size are in
 * the address (`?page=`, `?size=`, D43), so Back and a person's way back return to the pages the reader was on; new
 * words, another unit, another tab or another size start every unit from its first page. While the next answer is on
 * its way the one before stands, so a step or a letter never empties the list, and the answer to a search is said
 * aloud once it is there (4.1.3).
 *
 * Someone who manages nobody gets an empty list from the server, and the page says whom it is for. On a phone the people
 * are rows, so the page never scrolls sideways (1.4.10).
 */
function Personal({ user, admin }: { user: SessionUser; admin: boolean }) {
  const mobile = useMediaQuery(mobileQuery);
  const [search, setSearch] = useSearchParams();
  // The address as the last change left it: two changes in one event (Astryx's pager asks for page 1 right after a new
  // page size) build on each other instead of each starting from the address as it was drawn.
  const address = useRef(search);
  address.current = search;
  const size = sizeAsked(search);
  /** Changes the address. A change that leaves it as it is writes nothing, so Back never has a step that did nothing. */
  const go = (change: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(address.current);
    change(next);
    if (next.toString() === address.current.toString()) return;
    address.current = next;
    setSearch(next, { preventScrollReset: true, replace });
  };
  /** Anything but a step to another page of a unit is another list: every unit starts again from its first page. */
  const restart = (next: URLSearchParams) => next.delete(STAFF_PAGE);
  const [words, setWords] = useState('');
  // The server is asked with the words once they have stood still, and with what the address says of the list.
  const settled = useSettled(wordsAsked(words), SEARCH_PAUSE_MS);
  // New words are a new list, read from its first page. The pages in the address were stepped to under `pagedWords`:
  // from the moment other words have settled the selection leaves those pages out, so the server is asked once, for
  // the first page of the new words, and the list before stands until then, on the page it was on. The address loses
  // its pages in the same turn, replaced, so typing leaves nothing in Back; the router applies that later than a state
  // of the page's own, so the words count as the pages' only once the address is seen without them.
  const [pagedWords, setPagedWords] = useState(settled);
  const renewed = settled !== pagedWords;
  useEffect(() => {
    if (!renewed) return;
    if (search.has(STAFF_PAGE)) go(restart, true);
    else setPagedWords(settled);
  }, [renewed, settled, search]);
  const show = search.get(SHOW);
  const select = useMemo(() => {
    if (!renewed) return selectOf(search, settled);
    const first = new URLSearchParams(search);
    first.delete(STAFF_PAGE);
    return selectOf(first, settled);
  }, [search, settled, renewed]);
  const { drawn, allGroups, directory, pagesQ, rowsQs } = useStaffPages(select, show, size, settled);
  const list = drawn?.list;
  const answers = drawn?.answers ?? new Map<string, Answer>();
  const multiUnit = (allGroups?.length ?? 0) > 1;
  const single = allGroups?.length === 1;
  const unitId = search.get(STAFF_UNIT);
  const selectedUnit = multiUnit ? allGroups?.find(group => group.id === unitId) : undefined;
  const lens = list?.lenses.find(l => l.capability === show);
  const inCard = !lens && single;
  // One unit on the page, the reader's only one or the one they chose: its page is the number alone in the address.
  // The search does not decide this, so the address keeps its form while the reader types.
  const alone = single || !!selectedUnit;
  // The people are rows on a phone; wider, the table, which scrolls sideways within its card where its columns do not
  // fit (a data table's exception in 1.4.10), as it did before the panel left the page.
  const narrow = mobile;
  const searching = !!drawn?.words;
  // Several units under a search: one nobody matches on is left out. A single unit keeps the card that owns the
  // search field and its empty state.
  const groups = (list?.groups ?? []).filter(g => !searching || inCard || g.total > 0);
  // How many people the search leaves, each once whatever number of units they are on.
  const hits = list?.found ?? 0;
  const found = hits > 0;
  // The list drawn answers the list asked for (its words and its size; the tab and the unit it always does), so only
  // a unit's page can differ: a step whose people are on their way. The pager then stands on the page stepped to from
  // the press and the unit's card says it is busy, while the page before stands. Astryx's `changeAction` is not used
  // for this: the router applies an address change as a transition, which React holds until the pager's action has
  // ended, so the action would wait for a page that is not asked for before it ends (tried 2026-12-03).
  const stepped = !!drawn && drawn.words === settled && drawn.size === size;
  const parts = groups.map(g => unitPage(g, drawn?.size ?? size, stepped ? pageAsked(select, g.id, alone) : undefined));
  // Everybody of the units drawn, each once, before the search.
  const total = list?.people ?? 0;
  // The answer to a search comes after the letters, so how many it found is said once it is there (4.1.3). Nobody
  // found is said by the empty state that takes the rows' place, which speaks for itself.
  const announce = useAnnounce();
  const said = useRef('');
  useEffect(() => {
    const now = drawn?.words ?? '';
    if (now && now !== said.current && hits) announce(`${hits} ${hits === 1 ? 'träff' : 'träffar'} bland medarbetarna`);
    said.current = now;
  }, [drawn?.words, hits, announce]);
  const action = useEntityAction();
  usePageTitle(lens ? `${lens.title} · Personal` : 'Personal');

  // Each person's link, by Clew's id, so a dialog closed from an address can give the focus back to it.
  const openerEls = useRef(new Map<string, HTMLElement>());
  const openers = useCallback<Openers>(
    id => el => {
      if (!id) return;
      if (el) openerEls.current.set(id, el);
      else openerEls.current.delete(id);
    },
    [],
  );
  // A lens over everybody as numbers: a tab's count and a key figure. The lens of the tab came with its list.
  const lenses = list?.lenses ?? [];
  const summaryQs = useQueries({
    queries: lenses.map(l => ({
      ...entitySummaryQuery('person', l.capability, total, selectedUnit?.id),
      enabled: l.capability !== lens?.capability,
    })),
  });
  const summaries = new Map(
    lenses.map((l, i) => [
      l.capability,
      answered(l.capability === lens?.capability ? list?.lens?.summary : summaryQs[i]?.data),
    ]),
  );
  // What did not answer, of what the page shows: under a lens its source; on Medarbetare each chosen source, for the
  // people drawn or for the numbers over everybody.
  const shown = lens ? [lens.capability] : list ? sourcesRead(list) : [];
  const heard = new Map(answers);
  if (!lens)
    lenses.forEach((l, i) => {
      const q = summaryQs[i];
      const status = q?.isError ? 'failed' : q?.data && q.data.status !== 'ok' ? q.data.status : undefined;
      if (status && heard.get(l.capability)?.status === 'ok') heard.set(l.capability, { status });
    });
  const pending = !drawn && !pagesQ.isError;
  const silent = list ? silentOf(list, heard, shown) : [];
  // Försök igen asks again only what did not answer; the rest stands as it is.
  const unanswered = lens
    ? [pagesQ]
    : [
        ...rowsQs.filter(q => q.isError || (q.data && q.data.status !== 'ok')),
        ...summaryQs.filter(q => q.isError || (q.data && q.data.status !== 'ok')),
      ];
  const retry = () => unanswered.forEach(q => void q.refetch());
  const retrying = unanswered.some(q => q.isFetching);
  const ctx: Context | null = list ? { list, answers, openers, start: action.start } : null;

  // The list glides when a lens reorders it or the search narrows it (Astryx's useAnimatedLayout), within the page.
  const root = useRef<HTMLDivElement>(null);
  const animatedLayout = useAnimatedLayout({ containerRef: root });
  // A step to another page of a unit is taken at the foot of its card and read from its head, so the unit's heading
  // comes back into view. Focus stays on the pager, where the next step is taken.
  const turn = (unitId: string, page: number) => {
    go(next => pageSet(next, unitId, alone, page));
    document.getElementById(unitHeadingId(unitId))?.scrollIntoView({ block: 'start' });
  };
  const resize = (chosen: number) =>
    go(next => {
      restart(next);
      if (chosen === STAFF_PAGE_SIZES[0]) next.delete(STAFF_SIZE);
      else next.set(STAFF_SIZE, String(chosen));
    });
  const lensAnswer = lens ? answers.get(lens.capability) : undefined;
  const lensSilent = !!lens && lensAnswer?.status !== 'ok' && lensAnswer?.status !== 'pending';
  const silentLine = <SilentSources silent={silent} retrying={retrying} onRetry={retry} />;
  const badges = new Map(
    (list?.lenses ?? []).map(l => [
      l.capability,
      <LensBadge key={l.capability} summary={summaries.get(l.capability)} />,
    ]),
  );
  // A lens's own line (artboard B): its heading, its note, its counts and its source, before its table.
  const lensLine =
    lens && !searching
      ? [
          lensAnswer?.status === 'ok' ? lensAnswer.heading : undefined,
          lensAnswer?.status === 'ok' ? lensAnswer.note : undefined,
          lensAnswer?.status === 'ok'
            ? valueCounts(lens.view, summaries.get(lens.capability)?.values ?? [])
            : undefined,
          // Clew's own domain is named as Clew (artboard B), any other source by its name.
          lens.own ? 'Clew' : lens.source,
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
  // What the assistant beside the tab is about (D141 rule 4): under a lens its source, read through its overviews, with
  // the lens beside the conversation it opens as (`?lens=`); on Medarbetare the people and the columns' sources.
  const views = useQuery(areasQuery).data?.views;
  const subject = lens
    ? pageSubject({
        key: `lens:${lens.capability}`,
        title: lens.title,
        reads: sourceReads(lens),
        views,
        search: `?lens=${encodeURIComponent(lens.capability)}`,
      })
    : list || pagesQ.isError
      ? pageSubject({
          key: 'staff',
          title: 'Medarbetare',
          reads: staffReads(list ?? { columns: [], lenses: [] }),
          views,
        })
      : null;
  // One unit's register has its search inside its card (D130 item 16); several units share one in the page's header.
  const searchRef = useRef<HTMLInputElement>(null);
  const searchField =
    list && (total > 0 || multiUnit) ? (
      <TextInput
        ref={searchRef}
        type="search"
        label="Sök medarbetare"
        isLabelHidden
        placeholder="Sök medarbetare"
        value={words}
        onChange={setWords}
        // The list on the page is the one before until the server has answered the words typed.
        isLoading={wordsAsked(words) !== (drawn?.words ?? '') && !pagesQ.isError}
        hasClear
        autoComplete="off"
        size={inCard ? 'lg' : 'md'}
        width={mobile ? '100%' : inCard ? 480 : 260}
      />
    ) : undefined;
  const filters = multiUnit && allGroups && (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Selector
        label="Enhet"
        isLabelHidden
        value={selectedUnit?.id ?? ALL_UNITS}
        options={[
          { value: ALL_UNITS, label: 'Alla enheter' },
          ...allGroups.map(g => ({ value: g.id, label: g.label })),
        ]}
        onChange={value =>
          go(next => {
            restart(next);
            if (value === ALL_UNITS) next.delete(STAFF_UNIT);
            else next.set(STAFF_UNIT, value);
          })
        }
        presentation="adaptive"
        width={mobile ? '100%' : 224}
      />
      {searchField}
    </HStack>
  );
  const noMatches = (
    <EmptyState
      headingLevel={2}
      title="Ingen medarbetare heter så"
      description="Sök på en del av förnamnet eller efternamnet."
      actions={
        <Button
          label={selectedUnit ? 'Rensa sökning' : 'Visa alla'}
          onClick={() => {
            setWords('');
            searchRef.current?.focus();
          }}
        />
      }
    />
  );
  // The list could not be read, at first or for a new selection: the server's sentence as an alert, and a way to ask again.
  const failed = pagesQ.isError;
  const failure = (
    <VStack gap={2}>
      <Text as="p" role="alert">
        {errorMessage(pagesQ.error, 'Listan kunde inte läsas.')}
      </Text>
      <HStack>
        <Button
          size="sm"
          variant="secondary"
          label="Försök igen"
          isLoading={pagesQ.isFetching}
          onClick={() => void pagesQ.refetch()}
        />
      </HStack>
    </VStack>
  );
  const pagerOf = (part: UnitPage) => (
    <UnitPager part={part} single={single} size={drawn?.size ?? size} mobile={mobile} onTurn={turn} onSize={resize} />
  );
  // The unit's key figures over the register (D130 item 16), as the reference opens Personal: how many people it
  // lists, and the source coverage and marked people for each lens.
  const figures =
    list && !lens && !searching && total > 0 ? (
      <FigureRow>
        <KeyFigure
          label="Medarbetare"
          value={String(total)}
          name={`Medarbetare ${total}`}
          // Where they are: the unit, or how many units. The page's line under its title says the rest.
          foot={list.groups.length === 1 ? list.groups[0]!.label : `${list.groups.length} enheter`}
        />
        {list.lenses.map(l => {
          const summary = summaries.get(l.capability);
          if (!summary) return null;
          const covered = summary.covered;
          const coverage = `Uppgifter för ${covered} av ${total}`;
          const measure = 'Med varningsmarkering';
          return (
            <KeyFigure
              key={l.capability}
              label={l.title}
              value={covered ? String(summary.marked) : '–'}
              tone={summary.tone === 'alert' ? 'error' : summary.tone === 'warn' ? 'warning' : undefined}
              line={measure}
              foot={`${coverage} · ${l.own ? 'Clew' : l.source}`}
              href={lensHref(l.capability, selectedUnit?.id, size)}
              name={[l.title, covered && `${summary.marked} med varningsmarkering`, coverage]
                .filter(Boolean)
                .join(', ')}
            />
          );
        })}
      </FigureRow>
    ) : null;

  return (
    <PersonalFrame
      user={user}
      admin={admin}
      tab={lens?.capability ?? ALL_TAB}
      subject={subject}
      end={inCard ? null : filters || searchField}
      badges={badges}
      register={list ?? directory ?? null}
      selectedUnit={selectedUnit}
      label={lens ? lens.title : 'Medarbetare'}
    >
      <VStack gap={SECTION_GAP} ref={root}>
        <AsyncContent pending={pending} fallback={<ContentSkeleton />} gap={SECTION_GAP}>
          {/* A source's refusal of an action from a row's menu is said in its dialog alone (entity-actions.ts). */}
          {!failed && (silent.length > 0 || lensLine) && (
            <VStack gap={2}>
              {lensLine && <Text type="supporting">{lensLine}</Text>}
              {silentLine}
            </VStack>
          )}
          {action.dialog}
          {!failed && found && figures}
          {
            // The list could not be read. One unit's card owns the search field, so the card stays and says it where
            // its rows would stand: the reader can change the words as well as ask again, and the focus is not lost.
            failed && !(ctx && inCard && total > 0) ? (
              failure
            ) : ctx && total === 0 && !selectedUnit ? (
              <EmptyState
                headingLevel={2}
                title="Inga medarbetare att visa"
                description="Här ser den som är chef sina medarbetare. Katalogen avgör vem som rapporterar till vem; be systemförvaltaren om det inte stämmer."
                actions={<Button label="Till startsidan" href="/" />}
              />
            ) : ctx && !found && !inCard && searching ? (
              noMatches
            ) : ctx && lens ? (
              // A lens whose source did not answer has nothing to list: the sentence above takes the table's place.
              lensSilent ? null : (
                parts.map(part => (
                  <LensUnit
                    key={part.group.id}
                    part={part}
                    pager={pagerOf(part)}
                    single={single}
                    lens={lens}
                    ctx={ctx}
                    narrow={narrow}
                    animatedLayout={animatedLayout}
                  />
                ))
              )
            ) : ctx ? (
              parts.map(part => (
                <AllUnit
                  key={part.group.id}
                  part={part}
                  pager={pagerOf(part)}
                  single={single}
                  ctx={ctx}
                  narrow={narrow}
                  animatedLayout={animatedLayout}
                  tools={inCard ? searchField : undefined}
                  empty={searching && !found ? noMatches : undefined}
                  failed={failed ? failure : undefined}
                />
              ))
            ) : null
          }
        </AsyncContent>
      </VStack>
      {/* Registrera intyg (D108 item 7) from an address that named it here: a dialog over the register, closed with a replace. */}
      {user.role === 'manager' && <RegisterHolding />}
    </PersonalFrame>
  );
}
