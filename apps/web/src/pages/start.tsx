import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { unresolvedExecution, type Area, type SessionUser, type Thread } from '@clew/contracts';
import {
  ArrowRightIcon,
  Badge,
  Banner,
  BoardCard,
  Button,
  Card,
  CARD_GAP,
  HStack,
  Icon,
  Link,
  SparklesIcon,
  StackItem,
  StatusNotice,
  Text,
  TextInput,
  Theme,
  useAnnounce,
  useAppearance,
  useEntryAnimation,
  useMediaQuery,
  useToast,
  VStack,
} from '@clew/ui';
import { STATUS } from '@clew/ui/status-words';
import { dayLabel, today } from '@clew/calendar/dates';
import { errorMessage, noCalendar } from '../query-policy';
import { areasQuery, assistantQuery, threadsQuery, todayQuery } from '../queries';
import { groupThreads } from '../stream';
import { useReceiptArrivals } from '../linger';
import { NeedRow } from '../components/work/need-row';
import { declaredPage, figureHref, viewPageHref, type ViewTarget } from '../view-address';
import { itemPageHref, needsYouOf, rowFacts, sourcesNotice, todoHref } from '../work-items';
import { DOT } from '../dot';
import { useConversation, type AskFrom } from '../components/conversation/conversation-context';
import { ConversationPage } from './conversation';
import { NewQuestionPage } from './new-question';
import { ASSISTANT_PARAM, asksAbout } from '../conversation-about';

/**
 * The column fades in when it changes hands (D92): a conversation taking Hem's place when it is opened as a
 * conversation, and Hem coming back when the conversation closes. Keyed by whose turn it is, so each hand-over mounts
 * anew and gets Astryx's entry motion; what is on the page from the first paint does not animate, and reduced motion
 * shows it at once.
 */
function Entering({ children }: { children: (entry: EntryStyle) => ReactNode }) {
  const entry = useEntryAnimation('fadeIn');
  return <>{children(entry ?? undefined)}</>;
}
import { useNav, type NavCurrent } from '../components/shell/nav';
import { Shell, mobileQuery, shortQuery } from '../components/shell/shell';
import { ReceiptNotice, receiptMessage } from '../components/work/receipt-notice';
import { MyCommitments } from '../components/work/my-commitments';
import { NoCalendar, TodayCard } from '../components/hem/today';
import { hemLine, useClearCorner } from '../components/shell/assistant-corner';
import { silentLine, staleWhy, useSaySilent, useSilentSources } from '../components/shell/silent-sources';
import { Lage } from '../components/hem/lage';
import { NewsBlock } from '../components/hem/news';
import { YearPlanBlock, YearPlanFocus, useYearPlanOnHem } from '../components/hem/year-plan';
import { FocusNews, focusDay, focusOf } from '../components/hem/focus-news';
import { HemAnswer, useAnswerStands } from '../components/hem/answer';
import { MyTools } from '../components/hem/my-tools';
import { usePageTitle } from '../page-title';
import { useMarks } from '../marks';
import { PageFrame, type EntryStyle } from '../components/shell/page-frame';
import { createAskFieldTheme } from '@clew/ui/theme';
import { useBranding } from '../branding';
import { lageUnit, unitsLine, workUnit } from '../user-units';

/** How many work items Hem shows under "Behöver dig" (board Hem): the most urgent; every one is in Att göra. */
const ON_HEM = 4;
/** At this width and below, the board's two columns stack (D130). */
const stackedBoardQuery = '(max-width: 1180px)';
/** Hem's address, the way back from every page Hem leads to (D116). */
const HEM = '/';
const EMPTY_THREADS: Thread[] = [];
const EMPTY_AREAS: Area[] = [];

const hourIn = new Intl.DateTimeFormat('sv-SE', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Stockholm' });
/** The greeting at the top of Hem (board Hem): the time of day in Stockholm and the person's first name. */
export function greetingOf(name: string, at: Date): string {
  const hour = Number(hourIn.format(at));
  const words = hour < 10 ? 'God morgon' : hour < 12 ? 'God förmiddag' : hour < 18 ? 'God eftermiddag' : 'God kväll';
  const first = name.trim().split(/\s+/)[0];
  return first ? `${words}, ${first}` : words;
}
/** The line under the greeting: the day ("Fredag 14 november") and the person's unit. */
const dayLine = (date: string, unit: string) => {
  const day = dayLabel(date);
  return [day.charAt(0).toLocaleUpperCase('sv-SE') + day.slice(1), unit].filter(Boolean).join(DOT);
};

/**
 * The start page (D34, D50, D112, D126). At `/` the column is Hem (D126, board Hem): the greeting and the day, one line
 * under them to ask Clew (`HemQuestion`, board HemFraga), and then the blocks. A question asked on the line is answered
 * in a card that takes the line's place under the greeting while it stands, with the line at its foot for the
 * follow-up (`HemAnswer`, D138 item 9; the direction the product owner approved on 2026-12-18, review
 * `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`, board Svar variant a): the page has one
 * field at any time, and as it moves the focus goes with it. The blocks are each a heading over its card that leads to
 * its place: first "Mina verktyg", what the person has starred in the entrances (the product owner, 2026-12-04;
 * `MyTools`); "Behöver dig", the most urgent work items, beside "I dag", the day as the calendar family draws it
 * (D32); for a manager "Läget på <enhet>", the unit's figures as tiles; then "Nyheter". The item that asks for the
 * person's read receipt stands above the blocks as one callout (Fokusnyhet). Under them the person's own action points (D96 item 7), drawn as a block, until they are
 * rows in Att göra. No digest sentences, no suggestion chips and no tool tiles but the person's own stars (D126 rule 8): the tools are in the rail
 * and on Alla verktyg, and Mina ärenden (D90) and what the person ordered or reported (D123) are two of them. Every row
 * and tile leads to the page of what it names (D126 rule 1), with Hem as the way back; nothing opens over Hem, and an
 * address that opened something beside it before leads to that thing's page (the shell's `panelRedirect`, rule 3).
 *
 * A conversation takes the column at `/conversations/:id` (D31), with what it is about in the panel beside it (rule 2):
 * the view an answer names, the card or view that was open when it was asked, or the page it was asked on. The address
 * is the state throughout (`panel-address.ts`).
 */
export function StartPage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const mobile = useMediaQuery(mobileQuery);
  // 1.4.10: with 480 px or less in height nothing is docked; the row joins the page and the whole page scrolls (D31 item 7).
  const short = useMediaQuery(shortQuery);
  // The board's two columns need the room the reference gives them; under it the blocks stand one under the other.
  const stacked = useMediaQuery(stackedBoardQuery);
  // Every read is a query (D33): one cache shared by the page, the cards, the rail and the conversation. A mutation writes the thread it returns into it (thread-cache.ts).
  const client = useQueryClient();
  const threadsQ = useQuery(threadsQuery);
  const areasQ = useQuery(areasQuery);
  const dayQ = useQuery(todayQuery);
  const assistantQ = useQuery(assistantQuery);
  const threads = threadsQ.data?.threads ?? EMPTY_THREADS;
  // The first read of the cards (D36): until it is here the page draws their shape, never "nothing needs you".
  const loadingThreads = threadsQ.isPending && !threadsQ.isFetched;
  const loadingAreas = areasQ.isPending && !areasQ.isFetched;
  const areas = areasQ.data?.areas ?? EMPTY_AREAS;
  const views = areasQ.data?.views;
  const day = dayQ.data ?? null;
  const assistant = assistantQ.data ?? null;
  const talk = useConversation();
  const params = useParams<{ conversationId?: string }>();
  const conversationId = params.conversationId && params.conversationId !== 'new' ? params.conversationId : null;
  // Ny fråga (D126 item 14): a new conversation whose address names nothing to ask about, before anything is asked, is
  // a page of its own. Once the first question is sent the transcript takes its place, and its address the page's.
  const { search } = useLocation();
  const fresh =
    params.conversationId === 'new' &&
    !asksAbout(search) &&
    // An assistant of another system beside a conversation not asked yet: the conversation's page, with its panel.
    !new URLSearchParams(search).get(ASSISTANT_PARAM) &&
    !talk.conversation &&
    !talk.pending &&
    !talk.error;
  /**
   * Where a view named on Hem leads (D126 rule 1): the page Clew's own read declares for its rows, else the view's own
   * page, with Hem as the way back.
   */
  const pageHref = (v: ViewTarget) => declaredPage(views, v.capability, v.input) ?? viewPageHref(v, HEM);
  /** A work item named on Hem: its own page (D112 item 4, D126 rule 1), with Hem as the way back. */
  const itemHref = (threadId: string) => itemPageHref(threadId, HEM);
  const toast = useToast();
  const announce = useAnnounce();
  // Hem's line (`HemQuestion`), and the box on the page: the conversation's own while its transcript has the column,
  // else the line, under the greeting or, while the answer's card stands, at the card's foot.
  const line = hemLine;
  const stands = useAnswerStands();
  const focusBox = () => (talk.open ? talk.focus() : line.current?.focus());
  // A card's own button changed it (in the pane beside a conversation, in an answer, in the callout): when that took
  // the focused button away, the focus goes to the item's title where the item is beside the transcript, else back to
  // the box, rather than to nothing (2.4.3). Told before the cache is written.
  const changed = useRef<{ at: number; id: string } | null>(null);
  const replace = useCallback((t: Thread) => {
    changed.current = { at: Date.now(), id: t.id };
  }, []);
  // The conversation changes cards too (a draft, a dismissal): it tells this page first, the same way a card's own button does.
  const { setThreadListener } = talk;
  useEffect(() => {
    setThreadListener(replace);
    return () => setThreadListener(null);
  }, [setThreadListener, replace]);
  useEffect(() => {
    const was = changed.current;
    changed.current = null;
    if (!was || Date.now() - was.at > 2_000 || document.activeElement !== document.body) return;
    // The item in the pane beside the transcript (`card-<id>`): its title, which the receipt now stands under.
    const beside = document.getElementById(`card-${was.id}-title`);
    if (beside) beside.focus();
    else focusBox();
  }, [threads]);
  // A receipt that has just arrived (D70): the row keeps its place for a moment, and a toast says where the item went,
  // with the way there and the way back. The toast stays until closed (2.2.1), as the Avfärda toast does.
  const lingering = useReceiptArrivals(threads, thread => {
    const dismiss = toast({
      body: (
        <QueryClientProvider client={client}>
          <ReceiptNotice threadId={thread.id} onChange={replace} dismiss={() => dismiss()} />
        </QueryClientProvider>
      ),
      isAutoHide: false,
      uniqueID: 'receipt:' + thread.id,
    });
    // Astryx says a toast from the text it can read in its body's elements, and the notice draws its words itself from
    // the item as it changes: they are said here, once, as the toast appears (4.1.3).
    if (thread.receipt) announce(receiptMessage({ ...thread, receipt: thread.receipt }));
  });
  const marks = useMarks();
  const now = new Date().toISOString();
  const todayDate = today();
  const all = useMemo(
    () => groupThreads(threads, now, todayDate, undefined, lingering),
    [threads, now.slice(0, 16), todayDate, lingering],
  );
  // What needs the person, in Att göra's order (D34): Hem shows the first few.
  const needsYou = useMemo(() => needsYouOf(all), [all]);
  // Fokusnyhet (D112, amended 2026-11-11): the most urgent item that asks for a read receipt stands above the blocks,
  // and is not a row under them too; any other such item stays an ordinary row.
  const news = useMemo(() => focusOf(needsYou), [needsYou]);
  // Årshjulet (D168): an entry that asks the manager to do something takes the focus surface while it is on. The
  // surface holds one thing, the newer of that entry and the focus news; the other is a row, the news under "Behöver
  // dig" and the entry as its work item there (item 14) where Hem draws it, else beside the board.
  const yearPlan = useYearPlanOnHem(user.id, {
    newsDay: focusDay(news),
    ready: !loadingThreads,
    manager: user.role === 'manager',
    work: threads,
    needs: needsYou,
  });
  // Until the year plan has answered it is not known which of the two has the surface, so neither is drawn: the news
  // would stand there for a moment and then give way.
  const focus = yearPlan.settled && !yearPlan.lifted ? news : undefined;
  // A focus news that gave the surface to the year plan stands first among what needs the person (D168 item 13), so a
  // notice that asks for a read receipt never leaves Hem.
  const gaveWay = yearPlan.lifted ? news : undefined;
  // The lifted entry's own work item is not a row under the card that says the same (D168 item 14), as the focus news
  // is not.
  const first = useMemo(() => {
    const rest = needsYou.filter(t => t.id !== news?.id && t.id !== yearPlan.liftedWork);
    return (gaveWay ? [gaveWay, ...rest] : rest).slice(0, ON_HEM);
  }, [needsYou, news, gaveWay, yearPlan.liftedWork]);
  // An entry is said once: one whose work item is among those rows is not in "Återkommande händelser" too. One whose
  // item is further down than Hem draws, set aside or handed on is listed, so it never leaves Hem.
  const yearPlanRows = useMemo(() => yearPlan.list(first), [yearPlan.list, first]);

  // The page's one alert: a read that failed before it had anything to show. A failed refetch keeps the old data and says nothing; the day and the model's status are extras.
  const failed = [threadsQ, areasQ].find(q => q.isError && q.data === undefined);
  const error = failed ? errorMessage(failed.error, 'Sidan kunde inte läsas.') : null;
  const railCurrent: NavCurrent = { surface: 'start', conversationId, conversation: talk.open, newQuestion: fresh };
  // A conversation names itself in the tab (`ConversationPage`: its question, or before one what it is about); Hem is
  // named and spoken here.
  usePageTitle(talk.open ? null : 'Hem');
  const manager = user.role === 'manager';
  const nav = useNav({ current: railCurrent, admin, manager });

  const assistantDown = !!assistant && assistant.configured && !assistant.available;
  const sources = threadsQ.data?.sources;
  // A source not read yet is said where the work is, and the page never says that nothing needs the person then; one
  // that does not answer is said on its own rows, and here only when nothing is left to draw (D116, amended 2026-11-12).
  const sourcesLine = sourcesNotice(sources);
  const silent = useSilentSources();
  const say = useSaySilent();
  /**
   * The day's calendar (D116, amended 2026-11-12). The person has none when the registry does not show it to them (D23)
   * or their account has none bound; then "I dag" says so, without a warning. A day that cannot be read otherwise is the
   * calendar not answering: said in the block, since when it last answered (its status with the cards, else this page's
   * last read of the day), with "Försök igen", and once in the session aloud.
   */
  const systems = areasQ.data?.systems;
  const calendarHidden =
    (!!systems && !systems.some(s => s.connector === 'calendar')) || noCalendar(dayQ.error) === 'hidden';
  const withoutCalendar = calendarHidden || noCalendar(dayQ.error) === 'unbound';
  const calendarSilent = dayQ.isError && !withoutCalendar;
  const calendarName = marks.system('calendar')?.source ?? 'Kalendern';
  const calendarSince = silent.of('calendar')?.since ?? (dayQ.data ? new Date(dayQ.dataUpdatedAt).toISOString() : null);
  useEffect(() => {
    if (calendarSilent && silent.named) say([{ connector: 'calendar', source: calendarName }]);
  }, [calendarSilent, silent.named, calendarName, say]);

  /**
   * A work item's supporting line on Hem (board Hem): the system it comes from and why it is here. A system of Clew's
   * own (an owned domain such as introductions, the house mark of D71: a known system without an ordinal) is not named,
   * since the whole page is Clew's: the reason alone. Its state in words where the pile and the due badge do not already
   * say it: "Ska göras" is what every row under Behöver dig is, so only another state is named (a proposal, a notice, a
   * reminder, an action that waits on its source or needs a check). An open item whose system does not answer says at
   * the end that it may be old (D116, amended 2026-11-12).
   */
  const lineOf = (t: Thread) => {
    const facts = rowFacts(t, now, todayDate);
    const mark = marks.ofThread(t);
    const own = !!marks.system(mark.connector) && mark.ordinal === null;
    const stale = t.state === 'open' && !!silent.of(t.connector);
    // "Behöver dig" is the card's own heading: the state of an item with nothing to decide is not said again under it.
    const plain = facts.state.label.startsWith('Ska göras') || facts.state.label === STATUS['needs-you'].word;
    const state = plain && !unresolvedExecution(t) ? null : facts.state.label;
    // D135: the unit the work item is about, for a person with several.
    return [own ? null : mark.source, workUnit(user, t), state, stale ? staleWhy(facts.why) : facts.why]
      .filter(Boolean)
      .join(DOT);
  };
  /**
   * A work item as a row of "Behöver dig" (D130 item 13): an edge in its due day's colour, its name, the line that says
   * where it is from and why, the due day as its badge and the button that names its next press (`NeedRow`, D142). The answer under the
   * line draws the items it names with the same row (D138 item 9); only the board's own rows carry the id the focus is
   * sent to.
   */
  const needRow = (t: Thread, id?: string) => {
    const due = rowFacts(t, now, todayDate).due;
    return (
      <NeedRow
        thread={t}
        {...(id ? { id } : {})}
        status={due?.variant === 'error' ? 'error' : due?.variant === 'warning' ? 'warning' : 'neutral'}
        meta={lineOf(t)}
        href={itemHref(t.id)}
        end={due ? <Badge variant={due.variant} label={due.label} /> : undefined}
      />
    );
  };
  /**
   * "Behöver dig" (D112 item 2; D130 item 13): the most urgent work items as rows in a board card, the count after the
   * heading and the way to all of them in Att göra. While the cards load the card keeps its shape; with nothing to draw
   * it says so in the card.
   */
  const needsBlock = (
    <BoardCard
      id="behover-dig"
      title="Behöver dig"
      count={loadingThreads ? undefined : needsYou.length}
      countLabel="behöver dig"
      action={loadingThreads ? undefined : <Link href={todoHref({})}>Visa alla</Link>}
      pending={loadingThreads}
      pendingLabel="Hämtar det som behöver dig …"
    >
      {(sourcesLine || first.length === 0) && (
        <VStack gap={1}>
          {sourcesLine && (
            <Text as="p" role="status">
              {sourcesLine}
            </Text>
          )}
          {first.length === 0 && (
            <Text as="p" color="secondary">
              {sourcesLine || silent.list.length
                ? 'Inväntar källornas besked.'
                : news || yearPlan.liftedWork
                  ? 'Inget mer behöver dig just nu.'
                  : 'Inget behöver dig just nu.'}
            </Text>
          )}
          {/* With nothing to draw, the system that does not answer is named where its work items would be. */}
          {first.length === 0 && silent.list.length > 0 && (
            <Text as="p" type="supporting">
              {`${silent.list.map(silentLine).join('. ')}.`}
            </Text>
          )}
        </VStack>
      )}
      {first.length > 0 && (
        <VStack gap={2} role="list" aria-label="Behöver dig">
          {first.map(t => (
            <VStack key={t.id} role="listitem">
              {needRow(t, `work-${t.id}`)}
            </VStack>
          ))}
        </VStack>
      )}
    </BoardCard>
  );
  /**
   * "I dag" (D130 item 13): the day as the calendar family draws it (D32) in a board card, with the way to Kalender. It
   * is always drawn: a day that cannot be read says why in the card (D116, amended 2026-11-12) instead of leaving its
   * place to the others.
   */
  const dayBlock = (
    <BoardCard
      id="i-dag"
      title="I dag"
      list
      action={withoutCalendar ? undefined : <Link href="/calendar">Kalender</Link>}
      pending={loadingThreads || (dayQ.isPending && !calendarHidden)}
      pendingLabel="Hämtar i dag …"
    >
      <TodayCard
        bare
        view={withoutCalendar ? null : day}
        threads={threads}
        itemHref={itemHref}
        notice={
          withoutCalendar ? (
            <NoCalendar hidden={calendarHidden} />
          ) : calendarSilent ? (
            // The status vocabulary's notice (D126 item 13): it failed, since when, and the one move, Försök igen.
            <StatusNotice
              kind="failed"
              title={silentLine({ source: calendarName, since: calendarSince })}
              description="Dagens bokningar kan inte visas."
              action={{
                label: 'Försök igen',
                isLoading: dayQ.isFetching,
                clickAction: () => void dayQ.refetch(),
              }}
            />
          ) : undefined
        }
      />
    </BoardCard>
  );
  const lage = manager ? (
    <Lage
      areas={areas}
      loading={loadingAreas}
      // The unit the manager leads, which need not be the one they are employed on (D149).
      unitLabel={lageUnit(user).unitLabel}
      unitId={lageUnit(user).unitId || undefined}
      tileHref={area => figureHref(area.figure, areasQ.data, HEM)}
    />
  ) : null;
  /**
   * Hem's blocks, in the reference's order (D130): Mina verktyg, the callout, Läget, and the board's two columns. The
   * answer to what was asked on the line is not among them: it takes the line's place in the header (`below`).
   */
  const blocks = (
    <VStack gap={CARD_GAP}>
      {/* Mina verktyg (boards 11 and 12): what the person has starred in the entrances, over everything Start had. */}
      <MyTools />
      {error && (
        <Text as="p" role="alert" color="accent">
          {error}
        </Text>
      )}
      {/* Fokusnyhet (board Hem10): one callout above the blocks, while an item asks for the person's read receipt. */}
      {focus && <FocusNews thread={focus} href={itemHref(focus.id)} />}
      {yearPlan.lifted && (
        <YearPlanFocus
          item={yearPlan.lifted}
          onClose={() => {
            yearPlan.close();
            // The button leaves with the card: the focus goes to the box, as the reference's does.
            focusBox();
          }}
        />
      )}
      {/* Läget (D54, D117) before the work, as the reference's board has its key figures (D130): a manager's unit, each
          tile leading to the page of what it counts. On a phone the work comes first: Läget's tiles stand one under
          the other there, a screen of them, and what needs the person is what Hem is for. */}
      {mobile ? null : lage}
      {/* The board (D130 item 13), as the reference lays it out: what needs the person in the wide column, and beside
          it a narrow one with the day and the news. Where the window is too narrow for both, one under the other. */}
      {stacked ? (
        <VStack gap={CARD_GAP}>
          {needsBlock}
          {mobile ? lage : null}
          {dayBlock}
          <YearPlanBlock items={yearPlanRows} />
          <NewsBlock hrefFor={pageHref} />
          <MyCommitments />
        </VStack>
      ) : (
        <HStack gap={CARD_GAP} vAlign="start">
          <StackItem size="fill">
            <VStack gap={CARD_GAP}>
              {needsBlock}
              {/* The person's own action points (D96 item 7), drawn as a block, until they are rows in Att göra. */}
              <MyCommitments />
            </VStack>
          </StackItem>
          <VStack gap={CARD_GAP} width="clamp(360px, 28%, 400px)">
            {dayBlock}
            {/* Årshjulet (D168): what recurs over the year, under the day; what asks the manager to do something is lifted above. */}
            <YearPlanBlock items={yearPlanRows} />
            <NewsBlock hrefFor={pageHref} />
          </VStack>
        </HStack>
      )}
    </VStack>
  );
  // The box is a new one as Ny fråga gives way to the transcript, and as it comes back: the focus goes with it (D31).
  const wasFresh = useRef(fresh);
  useEffect(() => {
    if (wasFresh.current === fresh) return;
    wasFresh.current = fresh;
    // Not when Ny fråga gave way to a conversation with another system's assistant beside it: the person turned to
    // that assistant, and its panel's field takes the focus.
    if (new URLSearchParams(window.location.search).get(ASSISTANT_PARAM)) return;
    const frame = requestAnimationFrame(() => talk.focus());
    return () => cancelAnimationFrame(frame);
  }, [fresh]);
  // The line is a new one as the answer's card takes its place and as the card goes (2.4.3): a question sent from under
  // the greeting leaves the focus in the line at the card's foot, and "Stäng" or "Ny fråga" leave it in the line under
  // the greeting. This page is the one owner of that focus; the card's buttons only change the conversation. Only a
  // focus that left with what was taken away follows the line: one the person has put elsewhere meanwhile (a row, while
  // the answer was on its way and then failed) stays where it is.
  const stood = useRef(stands);
  useEffect(() => {
    if (stood.current === stands) return;
    stood.current = stands;
    const frame = requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!at || at === document.body) line.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [stands]);
  /**
   * What the column holds: Ny fråga's own page (D126 item 14), the conversation's page when a conversation is open (D31,
   * D126 rule 5), else Hem.
   */
  const column = (entry: EntryStyle) => {
    if (fresh) return <NewQuestionPage greeting={greetingOf(user.name, new Date())} entry={entry} />;
    if (talk.open) return <ConversationPage entry={entry} onChange={replace} />;
    // Hem (D130): the greeting, the day line and the line to ask in the frame's header, and the board under them.
    // While the answer's card stands it takes the line's place in the header, with the line at its foot (the product
    // owner, 2026-12-18). Nothing is pinned: the whole page scrolls under the shell's header, as the reference's start
    // page does, and the floating "Fråga AI" leads back to the line from anywhere on it.
    return (
      <PageFrame
        ask={{ none: 'assistant' }}
        entry={entry}
        plain
        title={greetingOf(user.name, new Date())}
        titleId="hem"
        meta={dayLine(todayDate, unitsLine(user))}
        below={
          stands ? (
            <HemAnswer
              threads={threads}
              row={needRow}
              foot={<HemQuestion field={line} stacked={mobile} followUp />}
              onFollowUp={() => line.current?.focus()}
              stacked={mobile}
            />
          ) : (
            <HemQuestion field={line} stacked={mobile} />
          )
        }
        label="Hem"
      >
        {blocks}
      </PageFrame>
    );
  };

  return (
    <>
      <KeepFocus open={talk.open} focus={focusBox} />
      <Shell
        user={user}
        nav={nav}
        height={short ? 'auto' : 'fill'}
        /* Page level (D8): one Banner in the shell's banner slot when the model is configured but not answering. Everything that is not prose keeps working. */
        banner={
          assistantDown ? (
            <Banner
              status="warning"
              container="section"
              collapsible={false}
              title="Modellen svarar inte just nu."
              description="Knapparna, ärendena, pushen och kalendern fungerar som vanligt. Rutan hittar bara exakta saker, och frågor i fri text väntar tills modellen är tillbaka."
              endContent={
                <Button
                  size="sm"
                  variant="secondary"
                  label="Försök igen"
                  clickAction={() => client.invalidateQueries()}
                />
              }
            />
          ) : undefined
        }
      >
        <Entering key={fresh ? 'new' : talk.open ? 'conversation' : 'hem'}>{column}</Entering>
      </Shell>
    </>
  );
}

/**
 * What Hem's line hands the conversation: nothing to ask about, and the answer in place (D138 item 9): the card takes
 * the line's place under the greeting with the line at its foot (the product owner, 2026-12-18), the column stays
 * Hem's and nothing navigates.
 */
const FROM_HEM: AskFrom = { chips: [], search: '', inPlace: true };
/**
 * Hem's question (D126 items 4 and 9, D130 item 14, D138 items 2 and 9): one line, the field and its button in one
 * pill. The line is the box: Enter or the button sends what is written (`submit`), and the answer stands as a card
 * (`HemAnswer`) in the line's place under the greeting, with the line at the card's foot (`followUp`; the direction the
 * product owner approved on 2026-12-18, review `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`,
 * board Svar variant a); the board stays below and the person stays on Hem. Under the greeting the button is "Fråga
 * AI" and the field asks "Vad vill du göra?"; with nothing written the button opens Ny fråga. At the card's foot the
 * button is "Skicka", the field asks for a follow-up, and with nothing written the button puts the focus in the field.
 * The next question asked there continues the card's conversation; after "Stäng" or "Ny fråga" a question starts a new
 * one, as every first question does. Enter with nothing written does nothing. The field is named "Fråga assistenten"
 * wherever it stands. While an answer is on its way the button shows it, and a second Enter is refused by the turn's
 * own guard. The field holds the conversation's draft, so a question half written is still there after a visit
 * elsewhere. Whom to ask, the model, `@` and dictation are the conversation page's box's. On a phone (`stacked`) the
 * button is its arrow alone, so its words are never cut (1.4.10).
 */
function HemQuestion({
  field,
  stacked,
  followUp = false,
}: {
  field: RefObject<HTMLInputElement | null>;
  stacked: boolean;
  /** At the answer card's foot, where it asks the follow-up. */
  followUp?: boolean;
}) {
  const talk = useConversation();
  const navigate = useNavigate();
  const { mode } = useAppearance();
  const branding = useBranding();
  const askTheme = useMemo(() => createAskFieldTheme(branding), [branding]);
  const [fieldVisible, setFieldVisible] = useState(true);
  useClearCorner(fieldVisible);
  useEffect(() => {
    const input = field.current;
    if (!input) return;
    const observer = new IntersectionObserver(([entry]) => setFieldVisible(!!entry?.isIntersecting));
    observer.observe(input);
    return () => observer.disconnect();
  }, [field]);
  const written = talk.value.trim() !== '';
  const ask = () => {
    if (written && !talk.busy) void talk.submit(talk.value, FROM_HEM);
  };
  // ⌘K takes the focus to the box from anywhere (the conversation's own keys); on Hem the box is this line.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') field.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [field]);
  // The field, its mark and its button stand in one pill (D130 item 14), as the reference draws its ask field: a card
  // in the theme's `ask` variant, and inside it a nested theme in which the field has no edge of its own.
  return (
    <Theme theme={askTheme} mode={mode}>
      <Card variant="ask" padding={2}>
        <HStack gap={3} vAlign="center" paddingInlineStart={stacked ? 1 : 3}>
          <Card variant="ai-mark" padding={2}>
            <Icon icon={SparklesIcon} color="inherit" />
          </Card>
          <StackItem size="fill">
            <TextInput
              ref={field}
              // Named as the assistant's field wherever it stands ("Fråga assistenten"); what it asks is its placeholder.
              label="Fråga assistenten"
              isLabelHidden
              size="lg"
              placeholder={followUp ? 'Ställ en följdfråga' : 'Vad vill du göra?'}
              value={talk.value}
              onChange={talk.setValue}
              onEnter={ask}
              enterKeyHint="send"
              status={talk.error ? { type: 'error', message: talk.error } : undefined}
            />
          </StackItem>
          {/* On a phone the button is its arrow alone, still named: its words would be cut in the pill (1.4.10). */}
          <Button
            label={followUp ? 'Skicka' : 'Fråga AI'}
            variant="ai"
            size="lg"
            {...(stacked ? { isIconOnly: true, icon: <Icon icon={ArrowRightIcon} color="inherit" /> } : {})}
            isLoading={talk.busy}
            onClick={() => {
              if (written) return ask();
              // A follow-up has nothing to open: the button leads to the field, where it is written.
              if (followUp) return field.current?.focus();
              talk.newConversation({ from: HEM, stay: true });
              navigate('/conversations/new');
            }}
          />
        </HStack>
      </Card>
    </Theme>
  );
}

/**
 * The box keeps focus across the transcript opening and closing (D31). Hem's line gives way to the box docked under the
 * conversation, and comes back when it closes, so each change of `open` gives the focus the one held to the other after
 * the commit. A conversation asked on another page arrives with its transcript already open: the box here takes the
 * focus the page's own box had (D50).
 */
function KeepFocus({ open, focus }: { open: boolean; focus: () => void }) {
  // Only a change of `open` moves the focus. `focus` is a new function on every render of the conversation's context,
  // so following it as well took the focus into the box on Hem's second render, past the skip link and the header.
  const last = useRef<boolean | null>(null);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  useEffect(() => {
    const before = last.current;
    last.current = open;
    if (before === null ? open : before !== open) focusRef.current();
  }, [open]);
  return null;
}
