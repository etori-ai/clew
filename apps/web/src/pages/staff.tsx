import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { EntityList, SessionUser } from '@clew/contracts';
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
  useMediaQuery,
  VStack,
} from '@clew/ui';
import { areasQuery, entityListQuery, entityRowsQuery } from '../queries';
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
  byNeed,
  lensSummary,
  pageAsked,
  pageOf,
  pageSet,
  peopleCount,
  silentOf,
  sizeAsked,
  sourcesRead,
  STAFF_PAGE,
  STAFF_PAGE_SIZES,
  STAFF_SIZE,
  staffReads,
  valueCounts,
  type Answer,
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
  const reads = usePeopleReads(capability, manager);
  if (!manager || listQ.isError) return <>{children}</>;
  if (!reads) return null;
  const href = peopleReadHref(
    { capability, input: parseInput(search.get('input')) },
    reads,
    insideClew(search.get('from')),
  );
  if (href === undefined) return null;
  return href ? <Navigate replace to={href} /> : <>{children}</>;
}

const ALL_UNITS = '*';

/** The people of a group whose name holds every word of the search, in the directory's order. */
function matching(groups: EntityList['groups'], words: string, keepEmptyCard: boolean): EntityList['groups'] {
  const terms = words.toLocaleLowerCase('sv-SE').split(/\s+/).filter(Boolean);
  if (!terms.length) return groups;
  const matches = groups.map(g => ({
    ...g,
    entities: g.entities.filter(e => {
      const name = e.name.toLocaleLowerCase('sv-SE');
      return terms.every(t => name.includes(t));
    }),
  }));
  // A single unit keeps the card that owns the search field and its empty state.
  return keepEmptyCard ? matches : matches.filter(g => g.entities.length > 0);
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
 * A unit is drawn a page at a time, twenty people unless the reader chooses fifty or a hundred (`pageOf`, Astryx's
 * `Pagination` under the unit's people; product owner, 2026-12-02, after a masked directory gave one person 1 701
 * reports and the page drew every row). Each unit is stepped through on its own, so every unit of the reader stands on
 * the page with its first people and none waits behind the pages of a larger one. The whole list is in the browser, so
 * the search, the unit filter, the key figures and a lens's order are over everybody and the pages are cut from what
 * they leave: a search never looks in one page alone. A unit's page and the size are in the address (`?page=`,
 * `?size=`, D43), so Back and a person's way back return to the pages the reader was on; new words, another unit,
 * another tab or another size start every unit from its first page.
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
  const listQ = useQuery(entityListQuery('person'));
  const list = listQ.data;
  const directoryGroups = list?.groups;
  const multiUnit = (directoryGroups?.length ?? 0) > 1;
  const single = directoryGroups?.length === 1;
  const unitId = search.get(STAFF_UNIT);
  const selectedUnit = multiUnit ? directoryGroups?.find(group => group.id === unitId) : undefined;
  const selectedGroups = useMemo(
    () => (selectedUnit ? [selectedUnit] : (directoryGroups ?? [])),
    [directoryGroups, selectedUnit],
  );
  const read = useMemo(() => (list ? sourcesRead(list) : []), [list]);
  const rowsQs = useQueries({ queries: read.map(c => entityRowsQuery('person', c)) });
  const answers = new Map<string, Answer>(read.map((c, i) => [c, answerOf(rowsQs[i]?.data, !!rowsQs[i]?.isError)]));
  const lens = list?.lenses.find(l => l.capability === search.get(SHOW));
  const inCard = !lens && single;
  // One unit on the page, the reader's only one or the one they chose: its page is the number alone in the address.
  // The search does not decide this, so the address keeps its form while the reader types.
  const alone = single || !!selectedUnit;
  // The people are rows on a phone; wider, the table, which scrolls sideways within its card where its columns do not
  // fit (a data table's exception in 1.4.10), as it did before the panel left the page.
  const narrow = mobile;
  const [words, setWords] = useState('');
  // New words are a new list, read from its first page; the step replaces the address, so typing leaves nothing in Back.
  const type = (next: string) => {
    setWords(next);
    go(restart, true);
  };
  const groups = useMemo(() => matching(selectedGroups, words, inCard), [selectedGroups, words, inCard]);
  const found = groups.some(g => g.entities.length > 0);
  // A lens lists a unit by need (D97). The order is the whole unit's, so it is made before the unit's pages are cut.
  const lensAnswer = lens ? answers.get(lens.capability) : undefined;
  const parts = (lens ? groups.map(g => ({ ...g, entities: byNeed(g.entities, lens, lensAnswer) })) : groups).map(g =>
    pageOf(g, pageAsked(search, g.id, alone), size),
  );
  const total = peopleCount(selectedGroups);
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
  // What the page draws waits for: the list, and the sources it shows (all of them on Medarbetare, the lens under a lens).
  const shown = lens ? [lens.capability] : read;
  const pending = listQ.isPending || shown.some(c => answers.get(c)?.status === 'pending');
  const silent = list ? silentOf(list, answers, shown) : [];
  // Försök igen asks again only the sources on the page that did not answer; the others stand as they are.
  const unanswered = read.flatMap((c, i) => (shown.includes(c) && answers.get(c)?.status !== 'ok' ? [rowsQs[i]] : []));
  const retry = () => unanswered.forEach(q => void q?.refetch());
  const retrying = unanswered.some(q => q?.isFetching);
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
  const lensSilent = !!lens && lensAnswer?.status !== 'ok' && lensAnswer?.status !== 'pending';
  const silentLine = <SilentSources silent={silent} retrying={retrying} onRetry={retry} />;
  const summaries = new Map(
    list?.lenses.map(l => [l.capability, lensSummary(l, answers.get(l.capability), selectedGroups)]),
  );
  const badges = new Map(
    (list?.lenses ?? []).map(l => [
      l.capability,
      <LensBadge key={l.capability} summary={summaries.get(l.capability)} />,
    ]),
  );
  const searching = !!words.trim();
  // A lens's own line (artboard B): its heading, its note, its counts and its source, before its table.
  const lensLine =
    lens && !searching
      ? [
          lensAnswer?.status === 'ok' ? lensAnswer.heading : undefined,
          lensAnswer?.status === 'ok' ? lensAnswer.note : undefined,
          lensAnswer?.status === 'ok' ? valueCounts(lens.view, summaries.get(lens.capability)?.rows ?? []) : undefined,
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
    : list || listQ.isError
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
        onChange={type}
        hasClear
        autoComplete="off"
        size={inCard ? 'lg' : 'md'}
        width={mobile ? '100%' : inCard ? 480 : 260}
      />
    ) : undefined;
  const filters = multiUnit && directoryGroups && (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Selector
        label="Enhet"
        isLabelHidden
        value={selectedUnit?.id ?? ALL_UNITS}
        options={[
          { value: ALL_UNITS, label: 'Alla enheter' },
          ...directoryGroups.map(g => ({ value: g.id, label: g.label })),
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
            type('');
            searchRef.current?.focus();
          }}
        />
      }
    />
  );
  const pagerOf = (part: (typeof parts)[number]) => (
    <UnitPager part={part} single={single} size={size} mobile={mobile} onTurn={turn} onSize={resize} />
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
          foot={selectedGroups.length === 1 ? selectedGroups[0]!.label : `${selectedGroups.length} enheter`}
        />
        {list.lenses.map(l => {
          const summary = summaries.get(l.capability);
          if (!summary) return null;
          const covered = summary.rows.length;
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
      selectedUnit={selectedUnit}
      label={lens ? lens.title : 'Medarbetare'}
    >
      <VStack gap={SECTION_GAP} ref={root}>
        {listQ.isError ? (
          <VStack gap={2}>
            <Text as="p" role="alert">
              {errorMessage(listQ.error, 'Listan kunde inte läsas.')}
            </Text>
            <HStack>
              <Button
                size="sm"
                variant="secondary"
                label="Försök igen"
                isLoading={listQ.isFetching}
                onClick={() => void listQ.refetch()}
              />
            </HStack>
          </VStack>
        ) : (
          <AsyncContent pending={pending} fallback={<ContentSkeleton />} gap={SECTION_GAP}>
            {/* A source's refusal of an action from a row's menu is said in its dialog alone (entity-actions.ts). */}
            {(silent.length > 0 || lensLine) && (
              <VStack gap={2}>
                {lensLine && <Text type="supporting">{lensLine}</Text>}
                {silentLine}
              </VStack>
            )}
            {action.dialog}
            {found && figures}
            {ctx && total === 0 && !selectedUnit ? (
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
                />
              ))
            ) : null}
          </AsyncContent>
        )}
      </VStack>
      {/* Registrera intyg (D108 item 7) from an address that named it here: a dialog over the register, closed with a replace. */}
      {user.role === 'manager' && <RegisterHolding />}
    </PersonalFrame>
  );
}
