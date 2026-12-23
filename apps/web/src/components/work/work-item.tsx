import { Fragment, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { daysUntil, sameSubject, type ItemEvent, type ReceiptRow, type Thread, type ThreadItem } from '@clew/contracts';
import {
  AreaMark,
  Badge,
  Button,
  Card,
  CheckboxList,
  CheckboxListItem,
  Divider,
  DocumentTextIcon,
  Heading,
  HStack,
  Icon,
  IconButton,
  Link,
  List,
  ListItem,
  MetadataList,
  MetadataListItem,
  ScrollableArea,
  Skeleton,
  StackItem,
  StatusMark,
  Text,
  UntrustedMarkdown,
  VStack,
  XMarkIcon,
  useMediaQuery,
} from '@clew/ui';
import { today } from '@clew/calendar/dates';
import { areasQuery, itemEventsQuery } from '../../queries';
import { errorMessage } from '../../query-policy';
import { executionStatus } from '../../execution-status';
import { useMarks } from '../../marks';
import { shortQuery } from '../../media';
import { readOf, withoutRead } from '../../panel-address';
import { decisionWord, reviewRows } from '../../review-session';
import { documentHref, reviewHref } from '../../review-address';
import { entityHref } from '../../person-address';
import { useSubjectNames } from '../../subject-names';
import { outcomeStatus, receiptRowsInOrder, type ItemStatus } from '../../status-of';
import {
  dueOf,
  fromClewItself,
  itemPageHref,
  noticeOf,
  reasonMark,
  rowsSaySomething,
  standingAnswerOf,
} from '../../work-items';
import { markdownHeadingStart } from '../../tool-run';
import { readPageHref } from '../../view-address';
import { whenWord } from '../../when-word';
import { useConversation } from '../conversation/conversation-context';
import {
  ActionRow,
  ItemLabel,
  SystemLine,
  TimerNote,
  leavingMark,
  reviewedAction,
  rowSystems,
  useThreadActions,
} from './card';
import { StaleMark, silentLine, useSilentSources } from '../shell/silent-sources';
import { PageFrame, narrowPageQuery } from '../shell/page-frame';
import { FactsInColumn } from '../shell/page-frame-context';
import { itemPageSubject } from '../conversation/page-conversation';
import { FoldedSection, ItemSection } from './item-section';

export { whenWord } from '../../when-word';

/**
 * A thing, drawn once (D126 rules 1 and 2, boards Att göra, Ärende and StatusPanel, `.claude/canvas/app/thing.tsx`): a
 * work item is the same parts wherever it is shown. Its page (`WorkItemPage`, `/items/<threadId>`, the
 * `work-item-detail` template) is the way back and the title, the buttons or the status notice directly under the
 * title, the read in the column and the facts in the end `LayoutPanel` (above the read where the window is narrow). Att
 * göra's reading pane (`WorkItem`, `place="pane"`) is the source line, the title as the link to the page and the buttons
 * or the notice, which never scroll out of view (the critique of 2026-11-13 found an opened item showing its middle),
 * then the sections. The same narrow item stands beside a conversation and in an answer.
 *
 * The read is named sections in one order (D126 item 13), each under a rule with its count beside its name: "Svar"
 * (the answer, on the item a standing task of the assistant's left, D176 item 9), "Uppgifter" (the facts, in the pane
 * and on a narrow page), what the item consists of (a notice's text, "Meddelandet"; the rows, "Rader", which for an
 * item reviewed one row at a time are also its documents, so they are listed once), "Varför ser jag detta?" (the
 * source's reason and the item's own summary), and "Händelser", folded. The state is said once, in
 * the notice: no fact repeats it. Nothing unfolds inside the item but Händelser (rule 3): each of its reads is a link to
 * the read's own page. Every fact comes from the item itself or from its audit rows (`/api/threads/<id>/events`);
 * nothing is guessed, and a field with nothing behind it is not drawn.
 */

const longDate = (date: string) =>
  new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(date.slice(0, 10) + 'T12:00:00Z'),
  );
const capital = (s: string) => (s ? s[0]!.toLocaleUpperCase('sv-SE') + s.slice(1) : s);
/** The person has decided, or the item is no longer theirs: when it was due is a plain fact, never a red badge. */
const decided = (thread: Thread) => !!thread.execution || !!thread.receipt || thread.state !== 'open';
/**
 * A due day as the title's badge says it (board Ärende: "Svara i dag"), on a plain to-do only: once the person has
 * decided, the notice says where it stands and the day is a fact (D126 item 13). A badge that only repeats the row's
 * word ("Påminnelse") is left out, as on the item's row.
 *
 * An item that asks for no answer (`status.noAnswer`), open, has no answer that can be late: its badge says the source's
 * reason instead ("Har gått ut", "Saknas"), in the colour its day gives it, or the notice's own where it has no day. A
 * reason too long for a badge is a sentence, which "Varför ser jag detta?" already holds, and is not drawn here.
 */
export function dueBadge(thread: Thread, day: string, status: ItemStatus) {
  const due = decided(thread) ? null : dueOf(thread, day);
  if (status.noAnswer) {
    const reason = thread.state === 'open' ? reasonMark(thread, day) : null;
    return reason ? <Badge variant={reason.variant} label={reason.label} /> : null;
  }
  if (!due || due.label === 'Påminnelse') return null;
  const label = due.label === 'Försenad' ? due.label : `Svara ${due.label.toLocaleLowerCase('sv-SE')}`;
  return <Badge variant={due.variant} label={label} />;
}
/** The source line: the system and the area; an item from Clew itself names its area alone (`fromClewItself`). */
export const sourceLine = (mark: { source: string; title: string }, own = false) =>
  [own ? '' : mark.source, mark.title].filter(Boolean).join(' · ');

/** Everything the parts of one work item share: its actions, its marks and where its reads lead. */
export function useWorkItem(thread: Thread, onChange: (thread: Thread) => void) {
  const title = useRef<HTMLHeadingElement>(null);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const areas = useQuery(areasQuery).data;
  const views = areas?.views;
  // This page without a read from before D126 in its address: the way back from a read's page.
  const from = withoutRead(pathname, search);
  // A read inside Clew is a link to its own page (D116, D126 rule 3), with the page the item is on as the way back; a
  // read of Clew's own that declares the page its rows are worked on leads there instead (`declaredPage`).
  const readHref = (a: Thread['actions'][number]) =>
    a.kind === 'read' && a.target !== 'link' ? readPageHref(thread, a, from, views) : undefined;
  // An address from before D126 that unfolded one of this item's reads in it (`open-card`, `open-action`) leads to the
  // read's page in its place. Only a read is ever followed: an address never makes a decision.
  const unfolded = readOf(new URLSearchParams(search));
  const named =
    unfolded?.threadId === thread.id
      ? thread.actions.find(a => a.id === unfolded.actionId && a.kind === 'read' && a.target !== 'link')
      : undefined;
  const redirect = named && views !== undefined ? readPageHref(thread, named, from, views) : null;
  useLayoutEffect(() => {
    if (redirect) navigate(redirect, { replace: true });
  }, [redirect]);
  const actions = useThreadActions({ thread, onChange });
  const marks = useMarks();
  const mark = marks.ofThread(thread);
  const systems = rowSystems(thread, marks);
  // A notice leads with its text, and its link out stands after the text instead of among the buttons.
  const notice = noticeOf(thread);
  const omit = notice?.out ? [notice.out.id] : undefined;
  const own = fromClewItself(thread, areas?.systems);
  const here = pathname + search;
  const rowsShown = rowsSaySomething(thread);
  // Each row has a document behind it, read on the review's page (D70, D73 amended 2026-11-12).
  const documents = !!reviewedAction(thread)?.preview && thread.items.some(i => i.selectable);
  return { title, actions, mark, systems, own, from: here, readHref, notice, omit, rowsShown, documents };
}
export type ItemState = ReturnType<typeof useWorkItem>;

/**
 * "Varför ser jag detta?" (board Ärende): the source's reason, where and when it came, and the item's own summary where
 * it says more than the reason (the invoices' match): no sentence of the item's stands without a heading.
 */
function Why({ thread, item }: { thread: Thread; item: ItemState }) {
  // The summary of an item with nothing to decide is its notice under the title, and that of an item a standing task
  // left is its answer under "Svar" (`standingAnswerOf`): neither is said again here.
  const noticed = item.actions.status.noDecision && !!item.actions.status.notice;
  const summary =
    !item.actions.reviewed &&
    !item.notice &&
    !noticed &&
    !standingAnswerOf(thread) &&
    thread.summary &&
    thread.summary !== thread.trigger.reason
      ? thread.summary
      : null;
  return (
    <VStack gap={3}>
      <Text as="p">
        {thread.trigger.reason.replace(/\.$/, '')}. Ärendet kom från {thread.trigger.source}{' '}
        {whenWord(thread.trigger.at)}.
      </Text>
      {summary && <Text as="p">{summary}</Text>}
    </VStack>
  );
}
/**
 * A notice's text (D112, amended 2026-11-12): what the person is asked to read, a paragraph per paragraph of the
 * source's text, and after it the item's link out to the whole of it, marked as leaving Clew (D111 rule 8).
 */
function NoticeText({ item }: { item: ItemState }) {
  const notice = item.notice!;
  const out = notice.out;
  return (
    <VStack gap={3}>
      {notice.paragraphs.map((p, i) => (
        <Text key={i} as="p">
          {p}
        </Text>
      ))}
      {!notice.paragraphs.length && <Text as="p">Källan har inte skickat någon meddelandetext.</Text>}
      {!out && (
        <Text as="p" type="supporting">
          Källan har inte skickat någon länk till ytterligare underlag.
        </Text>
      )}
      {out && (
        <HStack>
          <Button
            variant="secondary"
            label={out.label}
            clickAction={() => item.actions.perform(out)}
            {...leavingMark(out)}
          />
        </HStack>
      )}
    </VStack>
  );
}

/**
 * A row's name: for an item reviewed one row at a time with a document behind each row (D70, D73 amended 2026-11-12),
 * the link to the review's page at that row, where the document is drawn with the decision, so the rows and their
 * documents are one list (board StatusPanel's "Fakturor", D126 item 13) and Back gives the focus to the link again;
 * otherwise the row's own name (`ItemLabel`).
 */
function RowName({
  thread,
  item,
  row,
  semibold = false,
}: {
  thread: Thread;
  item: ItemState;
  row: { ref: string; label: string; subject?: ThreadItem['subject'] };
  semibold?: boolean;
}) {
  const step = item.documents ? thread.items.filter(i => i.selectable).findIndex(i => i.ref === row.ref) : -1;
  if (step >= 0)
    return (
      <Link
        href={documentHref(thread.id, step, item.from)}
        color="primary"
        weight={semibold ? 'semibold' : 'normal'}
        aria-label={`Öppna underlaget för ${row.label}`}
      >
        {row.label}
      </Link>
    );
  const own = thread.items.find(i => i.ref === row.ref);
  return own ? (
    <ItemLabel item={own} from={item.from} />
  ) : (
    <Text weight={semibold ? 'semibold' : 'normal'}>{row.label}</Text>
  );
}

/**
 * Individual review rows open the document and report the decisions kept in the draft. Only bulk actions have
 * selectable rows; the source's matching information is shown as the source wrote it.
 */
function Rows({ thread, item }: { thread: Thread; item: ItemState }) {
  const conversation = useConversation();
  const open = thread.state === 'open';
  const { selected, setSelected, selectable } = item.actions;
  const describe = (ref: string, detail: string) =>
    item.systems.multi ? (
      <SystemLine mark={item.systems.of.get(ref)} words={detail} />
    ) : (
      <Text type="supporting">{detail}</Text>
    );
  const eligible = reviewRows(thread);
  const { reviewed, draft } = item.actions;
  const bulk =
    selectable && (!reviewed || thread.actions.some(a => a !== reviewed && a.kind === 'execute' && a.usesItems));
  const rows = bulk ? (
    <VStack gap={2}>
      <Text type="supporting" color="secondary" hasTabularNumbers>
        {`${selected.length} av ${eligible.length} valda`}
      </Text>
      <Card padding={0}>
        <CheckboxList
          label="Rader"
          isLabelHidden
          value={selected}
          onChange={setSelected}
          isReadOnly={!open || !!executionStatus(thread.execution)}
          density="balanced"
          hasDividers
        >
          {thread.items.map(i => (
            <CheckboxListItem
              key={i.ref}
              value={i.ref}
              isDisabled={!i.selectable}
              align="start"
              label={<RowName thread={thread} item={item} row={i} />}
              description={describe(i.ref, i.detail)}
            />
          ))}
        </CheckboxList>
      </Card>
    </VStack>
  ) : (
    <Card padding={0}>
      <List density="balanced" hasDividers>
        {thread.items.map(i => (
          <ListItem
            key={i.ref}
            isSelected={conversation.chipped.includes(i.ref)}
            endContent={
              reviewed && open && draft.decisions[i.ref] ? (
                <Text type="supporting">{decisionWord[draft.decisions[i.ref]!]}</Text>
              ) : undefined
            }
            {...(item.documents ? { startContent: <Icon icon={DocumentTextIcon} color="secondary" /> } : {})}
            label={<RowName thread={thread} item={item} row={i} />}
            description={describe(i.ref, i.detail)}
          />
        ))}
      </List>
    </Card>
  );
  if (!reviewed) return rows;
  const judged = eligible.filter(row => draft.decisions[row.ref]).length;
  return (
    <VStack gap={2}>
      {thread.summary && <Text as="p">{thread.summary}</Text>}
      {open && (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {judged} av {eligible.length} granskade
        </Text>
      )}
      {rows}
    </VStack>
  );
}

/** A receipt row's state: its mark in the vocabulary, or "Inte skickad" for a row that was never sent. */
function Outcome({ outcome }: { outcome: ReceiptRow['outcome'] }) {
  const kind = outcomeStatus(outcome);
  return kind ? (
    <StatusMark kind={kind} />
  ) : (
    <Text type="supporting" color="secondary">
      Inte skickad
    </Text>
  );
}
/**
 * The receipt's rows after a decision (D70, board StatusPanel's "Fakturor"): each row read back, the unresolved first
 * and in semibold, its state's mark at its end (D126 item 13), the system that answered under it when the rows come from
 * several, and its document a link away where it has one.
 */
function ReceiptRows({ thread, item }: { thread: Thread; item: ItemState }) {
  const rows = receiptRowsInOrder(thread.receipt!.rows);
  return (
    <Card padding={0}>
      <List density="balanced" hasDividers aria-label="Kvitto, rad för rad">
        {rows.map(r => {
          const unresolved = r.outcome === 'unknown' || r.outcome === 'failed';
          return (
            <ListItem
              key={r.ref}
              {...(item.documents ? { startContent: <Icon icon={DocumentTextIcon} color="secondary" /> } : {})}
              label={<RowName thread={thread} item={item} row={r} semibold={unresolved} />}
              description={
                item.systems.multi ? (
                  <SystemLine mark={item.systems.of.get(r.ref)} words={r.detail} />
                ) : (
                  <Text type="supporting">{r.detail}</Text>
                )
              }
              endContent={<Outcome outcome={r.outcome} />}
            />
          );
        })}
      </List>
    </Card>
  );
}

/** What one event says, after who did it (board Ärende's Händelser). Facts the item holds; never a model's words. */
function eventWords(e: ItemEvent, thread: Thread): string {
  const source = thread.trigger.source;
  switch (e.kind) {
    case 'created':
      return thread.remindedAt || e.by === 'you'
        ? 'skapade ärendet'
        : `skapade ärendet: ${thread.trigger.reason.replace(/\.$/, '')}`;
    case 'updated':
      return `läste in ändringar från ${source}`;
    case 'snoozed':
      return e.until ? `lade ärendet åt sidan till ${whenWord(e.until)}` : 'lade ärendet åt sidan';
    case 'woken':
      return e.reason === 'changed' ? `tog upp ärendet igen när ${source} ändrade det` : 'tog upp ärendet igen';
    case 'reminder-set':
      return e.until ? `bad om en påminnelse ${whenWord(e.until)}` : 'bad om en påminnelse';
    case 'reminder-cancelled':
      return 'ångrade påminnelsen';
    case 'reminded':
      return 'påminde dig';
    case 'reminder-stopped':
      return 'stoppade påminnelsen eftersom behörigheten har ändrats';
    case 'dismissed':
      return 'avfärdade ärendet';
    case 'reopened':
      return 'återöppnade ärendet';
    case 'handed-on':
      return e.to ? `sa att ärendet väntar på ${e.to}` : 'sa att ärendet väntar på någon annan';
    case 'handed-back':
      return 'sa att det inte blev gjort';
    case 'decided':
      return e.action ? `beslutade: ${e.action}` : 'fattade ett beslut';
    case 'undo-decided':
      return 'bad om att ångra beslutet';
    case 'answered': {
      // The receipt on the item is the latest decision's: its headline goes with that answer, read back from the source.
      const headline =
        thread.receipt && e.execution && e.execution === thread.execution?.id
          ? `: ${thread.receipt.headline.replace(/\.$/, '')}`
          : '';
      if (e.outcome === 'succeeded') return `läste tillbaka svaret från ${source}${headline}`;
      if (e.outcome === 'partial') return `läste tillbaka ett delvis svar från ${source}${headline}`;
      if (e.outcome === 'failed') return `fick beskedet att det inte gick att genomföra i ${source}${headline}`;
      return `fick inget säkert besked från ${source}`;
    }
    case 'undo-closed':
      return 'tiden att ångra gick ut';
    case 'resolved':
      return `såg att ärendet inte längre är öppet i ${source}`;
  }
}
/**
 * "Händelser" (boards Ärende and StatusPanel): what Clew and the person did to the item, newest first, with what Clew
 * has planned at the top (the person's reminder or the time a set-aside item comes back), each a row of a list in a card
 * with when under it. Read from the item's audit rows; the person is "Du", never by name, and nobody else is named.
 * Folded by default (D126 item 13), with how many beside its name once they are read.
 */
function Events({
  thread,
  of,
  quiet = false,
}: {
  thread: Thread;
  of?: string | undefined;
  /** Its name in the body size, as "Varför ser jag detta?" beside it in the end panel of a review (D142). */
  quiet?: boolean;
}) {
  const events = useQuery(itemEventsQuery(thread.id, thread.updatedAt));
  const planned = (thread.timers ?? [])
    .filter(t => t.state === 'scheduled')
    .map(t => ({
      key: `${t.kind}:${t.dueAt}`,
      words: t.kind === 'reminder' ? `påminner dig ${whenWord(t.dueAt)}` : `tar upp ärendet igen ${whenWord(t.dueAt)}`,
    }));
  // Who did it is the first word of the row (board Ärende's Händelser), with no mark before it.
  const row = (key: string, by: 'you' | 'clew', words: string, when: string) => (
    <ListItem
      key={key}
      // As Text, which wraps: a label given as a string is cut to one line, and what is cut cannot be read (1.4.10).
      label={<Text>{`${by === 'you' ? 'Du' : 'Clew'} ${words}`}</Text>}
      description={<Text type="supporting">{when}</Text>}
    />
  );
  const body = events.isPending ? (
    <VStack gap={2} aria-busy="true">
      <Skeleton height={20} width="70%" />
      <Skeleton height={20} width="50%" />
    </VStack>
  ) : events.isError ? (
    <VStack gap={2}>
      <Text as="p">{errorMessage(events.error, 'Händelserna kunde inte hämtas just nu.')}</Text>
      <HStack>
        <Button
          size="sm"
          variant="secondary"
          label="Försök igen"
          isLoading={events.isFetching}
          onClick={() => void events.refetch()}
        />
      </HStack>
    </VStack>
  ) : (
    <Card padding={0}>
      <List hasDividers aria-label="Händelser, de senaste först">
        {planned.map(p => row(p.key, 'clew', p.words, 'planerat'))}
        {events.data.events.map((e, i) => row(`${e.at}:${i}`, e.by, eventWords(e, thread), whenWord(e.at)))}
      </List>
    </Card>
  );
  return (
    <FoldedSection
      title="Händelser"
      countWord="händelser"
      quiet={quiet}
      of={of}
      count={events.data ? planned.length + events.data.events.length : undefined}
    >
      {body}
    </FoldedSection>
  );
}
const hasEvents = (thread: Thread) => !!thread.timers?.some(t => t.state === 'scheduled') || thread.kind === 'pushed';

/**
 * The facts (board StatusPanel's `MetadataList`, the page's end panel and the pane's "Uppgifter"): the people and units
 * the rows name as links to their pages, when it is due, the source and when it came. Only what the item really has.
 * Where the item stands, what it waits on, when it comes back and when it was done are the notice's (D126 item 13: the
 * state is said once). When it was due is a badge while it is the person's to decide, and a plain date once decided.
 * On an item with nothing to decide the day is the last day of what the item is about, never an answer's: "Sista dag"
 * and the plain date.
 */
function Facts({ thread, item, columns }: { thread: Thread; item: ItemState; columns?: number | 'multi' }) {
  const day = today();
  const subjects = thread.items.filter(
    (i, n, all) => i.subject && all.findIndex(j => j.subject && sameSubject(j.subject, i.subject!)) === n,
  );
  const { nameOf } = useSubjectNames(subjects.map(i => i.subject!));
  const nothing = item.actions.status.noAnswer;
  const due = decided(thread) || nothing ? null : dueOf(thread, day);
  const deadline = thread.deadline?.slice(0, 10);
  const days = deadline ? daysUntil(deadline, day) : null;
  return (
    <MetadataList {...(columns ? { columns } : {})}>
      {subjects.length > 0 && (
        <MetadataListItem label="Berör">
          <VStack gap={1} hAlign="start">
            {subjects.map(i => {
              // The name Clew's directory holds is the link to the person's or unit's page (2.4.4). Until it is read, and
              // for one the reader may not open, the row's own words stand without a link: they say what the row is
              // ("Ansökan"), never whom it names, and the page would not open.
              const name = nameOf(i.subject!);
              const href = name ? entityHref(i.subject!, item.from) : null;
              return href ? (
                <Link key={i.ref} href={href}>
                  {name}
                </Link>
              ) : (
                <Text key={i.ref}>{name ?? i.label}</Text>
              );
            })}
          </VStack>
        </MetadataListItem>
      )}
      {deadline && (
        <MetadataListItem label={nothing ? 'Sista dag' : 'Svara senast'}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            {due ? <Badge variant={due.variant} label={due.label.toLocaleLowerCase('sv-SE')} /> : null}
            {(!due || days === null || days > 1) && <Text>{longDate(deadline)}</Text>}
          </HStack>
        </MetadataListItem>
      )}
      {/* An item from Clew itself has no source to name (`fromClewItself`). */}
      {!item.own && (
        <MetadataListItem label="Källa">
          <Text>{sourceLine(item.mark)}</Text>
        </MetadataListItem>
      )}
      <MetadataListItem label="Kom">
        <Text>{capital(whenWord(thread.createdAt))}</Text>
      </MetadataListItem>
    </MetadataList>
  );
}

/**
 * The read, under the head in the pane and in the page's column: its sections in their order, each only where it has
 * something to say, the first without the rule the head already draws above it.
 */
function Read({
  thread,
  item,
  level,
  idBase,
  facts,
  noticeActions,
  gap = 6,
  named,
}: {
  thread: Thread;
  item: ItemState;
  /** The sections' heading level. */
  level: number;
  idBase: string;
  /** The facts, where they stand in the read's flow (the pane, a narrow page): the first section. */
  facts?: ReactNode;
  noticeActions?: ReactNode;
  /** The space between the sections: the pane's step (board StatusPanel), or the page's wider one (board Ärende). */
  gap?: 6 | 8;
  /**
   * In an answer, where another item can stand beside the transcript or in another answer: each section is named by
   * its heading and the item's title, so no two regions on the page share a name.
   */
  named?: boolean;
}) {
  const receipt = thread.receipt;
  const status = item.actions.status;
  const id = (part: string) => `${idBase}-${thread.id}-${part}`;
  const of = named ? id('title') : undefined;
  const rowCount = receipt?.rows.length || thread.items.length;
  // The decided review is seen again from the end of the rows' heading (board StatusPanel: "Visa granskningen").
  const reviewLink = status.review ? (
    <Link href={reviewHref(thread.id, { from: item.from })}>Visa granskning</Link>
  ) : undefined;
  const sections: { key: string; draw: (divided: boolean) => ReactNode }[] = [];
  // The item a standing task of the assistant's left is its answer (D176 item 9): it leads, drawn as the conversation
  // draws an answer of the assistant's, its first level of heading right under the section's whatever level the model
  // began at, as a tool's text is (`markdownHeadingStart`), so the outline never skips one. Withheld, there is none.
  const answer = standingAnswerOf(thread);
  if (answer)
    sections.push({
      key: 'answer',
      draw: d => (
        <ItemSection divided={d} of={of} id={id('answer')} title="Svar" level={level}>
          <UntrustedMarkdown headingLevelStart={markdownHeadingStart(answer, level as 2 | 3 | 4 | 5)}>
            {answer}
          </UntrustedMarkdown>
        </ItemSection>
      ),
    });
  if (facts)
    sections.push({
      key: 'facts',
      draw: d => (
        <ItemSection divided={d} of={of} id={id('facts')} title="Uppgifter" level={level}>
          <Card variant="muted" padding={4}>
            {facts}
          </Card>
        </ItemSection>
      ),
    });
  if (item.notice)
    sections.push({
      key: 'notice',
      draw: d => (
        <ItemSection divided={d} of={of} id={id('notice')} title="Meddelandet" level={level}>
          <NoticeText item={item} />
          {noticeActions}
        </ItemSection>
      ),
    });
  if (item.rowsShown)
    sections.push({
      key: 'rows',
      draw: d => (
        <ItemSection divided={d} of={of} id={id('rows')} title="Rader" level={level} count={rowCount} end={reviewLink}>
          {receipt?.rows.length ? <ReceiptRows thread={thread} item={item} /> : <Rows thread={thread} item={item} />}
        </ItemSection>
      ),
    });
  // Also after a decision (board StatusPanel): why the item came still answers why it is here. Folded and in the body
  // size wherever an item is drawn (the product owner, 2026-11-16): it explains, and stood before what is acted on.
  sections.push({
    key: 'why',
    draw: () => (
      <FoldedSection title="Varför ser jag detta?" quiet of={of}>
        <Why thread={thread} item={item} />
      </FoldedSection>
    ),
  });
  return (
    <VStack gap={gap}>
      {sections.map((s, i) => (
        <Fragment key={s.key}>{s.draw(i > 0)}</Fragment>
      ))}
      {hasEvents(thread) && <Events thread={thread} of={of} />}
    </VStack>
  );
}

/**
 * What stands under the buttons or the notice when it applies: a reminder that could not be scheduled, a draft, a
 * refusal, a system that may be old (unless the notice already says it does not answer); and the confirmation and the
 * action dialog the buttons open.
 */
export function Notes({ thread, item, status }: { thread: Thread; item: ItemState; status: ItemStatus }) {
  const draft = thread.messages.at(-1)?.meta?.draft;
  const silent = useSilentSources().of(thread.connector);
  const said = !!silent && !!status.notice?.description?.includes(silentLine(silent));
  return (
    <>
      <TimerNote thread={thread} />
      {draft && thread.state === 'open' && (
        <Text type="supporting" as="p">
          Utkast från samtalet. Inget är skickat förrän du trycker på knappen här.
        </Text>
      )}
      {silent && thread.state === 'open' && !said && <StaleMark silent={silent} />}
      {item.actions.error && (
        <Text as="p" role="alert" color="accent">
          {item.actions.error}
        </Text>
      )}
      {item.actions.confirmation}
      {item.actions.dialog}
    </>
  );
}

/**
 * What a work item says about itself beside its rows, where its page is the review of them one at a time (D142,
 * `ReviewedItem`): the facts under "Uppgifter", then "Varför ser jag detta?" and "Händelser", folded, as its read has
 * them. From five rows, where the steps give way to a progress bar, the rows are a list before the facts (`rows`).
 */
export function ItemAbout({
  thread,
  item,
  rows,
  columns,
}: {
  thread: Thread;
  item: ItemState;
  rows?: ReactNode;
  /** The facts' columns where they stand in the page's column instead of the end panel. */
  columns?: number | 'multi';
}) {
  const id = `item-${thread.id}-about`;
  return (
    <VStack gap={6}>
      {rows}
      {rows && <Divider />}
      <VStack as="section" gap={4} aria-labelledby={id}>
        <Heading id={id} level={3} accessibilityLevel={2}>
          Uppgifter
        </Heading>
        <Facts thread={thread} item={item} {...(columns ? { columns } : {})} />
      </VStack>
      <FoldedSection title="Varför ser jag detta?" quiet>
        <Why thread={thread} item={item} />
      </FoldedSection>
      {hasEvents(thread) && <Events thread={thread} quiet />}
    </VStack>
  );
}

/** Where a work item is drawn at its narrow width: Att göra's reading pane, beside a conversation, in an answer. */
export type ItemPlace = 'pane' | 'answer';
/**
 * The work item at its narrow width (D126 rule 2, board StatusPanel's pane): the source line, the title as the link to
 * the item's page (the name is the way in; "Öppna som sida" is gone) with ✕ beside it where the item can be let go of,
 * the buttons or the status notice directly under the title, then a rule and the read with "Uppgifter" first. In the
 * reading pane the head stands still and the read scrolls under it, so the decision never leaves the screen; on a short
 * screen (1.4.10) and in an answer it all follows in one flow. An `article` named by its title.
 */
export function WorkItem({
  thread,
  place,
  headingLevel,
  onChange,
  onClose,
  ask,
  marked,
  tools,
  under,
}: {
  thread: Thread;
  place: ItemPlace;
  /** The title's level in the page's outline; the sections are one under it. */
  headingLevel: 2 | 3;
  onChange: (thread: Thread) => void;
  /** Let go of the item where it is open beside a list: its ✕, at the end of the title's row. */
  onClose?: () => void;
  /** "Fråga assistenten" among the buttons (`AskClew`); absent beside the conversation about the item and in its answers. */
  ask?: ReactNode;
  /** Beside a conversation: the area's mark at the start of the header, before the source line that says it in words. */
  marked?: boolean;
  /** Beside a conversation: what stands before ✕ at the end of the title's row (the menu over what the conversation has named). */
  tools?: ReactNode;
  /**
   * In a reading pane: a part of its own under the read, at the pane's foot (Att göra's conversation with the assistant
   * and its box, D141 rule 5). The read scrolls above it; on a short screen it follows the read in the one flow.
   */
  under?: ReactNode;
}) {
  const short = useMediaQuery(shortQuery);
  const idBase = place === 'answer' ? 'thread' : 'card';
  const item = useWorkItem(thread, onChange);
  const pinnedHead = place === 'pane' && !short;
  const inset = place === 'pane' ? 6 : 0;
  const actions = (
    <ActionRow
      thread={thread}
      actions={item.actions}
      readHref={item.readHref}
      omit={item.omit}
      ask={ask}
      titleRef={item.title}
      reviewShown={item.rowsShown}
      beside={place === 'pane'}
    />
  );
  const head = (
    <VStack gap={4}>
      <HStack gap={3} vAlign="start">
        {marked && <AreaMark ordinal={item.mark.ordinal} icon={item.mark.icon} />}
        <StackItem size="fill">
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              {sourceLine(item.mark, item.own)}
            </Text>
            <Heading
              ref={item.title}
              id={`${idBase}-${thread.id}-title`}
              tabIndex={-1}
              level={2}
              accessibilityLevel={headingLevel}
            >
              <Link href={itemPageHref(thread.id, item.from)} color="primary" type="inherit" weight="semibold">
                {thread.title}
              </Link>
            </Heading>
          </VStack>
        </StackItem>
        {(tools || onClose) && (
          <HStack gap={1} vAlign="center">
            {tools}
            {onClose && (
              <IconButton
                variant="ghost"
                label="Stäng ärendet"
                icon={<Icon icon={XMarkIcon} size="sm" />}
                onClick={onClose}
              />
            )}
          </HStack>
        )}
      </HStack>
      {!item.notice && actions}
      <Notes thread={thread} item={item} status={item.actions.status} />
    </VStack>
  );
  const read = (
    <Read
      thread={thread}
      item={item}
      level={headingLevel + 1}
      idBase={idBase}
      noticeActions={actions}
      named={place === 'answer'}
      facts={<Facts thread={thread} item={item} columns={2} />}
    />
  );
  if (pinnedHead)
    return (
      <VStack
        as="article"
        height="100%"
        tabIndex={-1}
        aria-label={`Ärende: ${thread.title}`}
        id={`${idBase}-${thread.id}`}
      >
        <VStack paddingInline={inset} paddingBlockStart={inset} paddingBlockEnd={6} gap={6}>
          {head}
          <Divider />
        </VStack>
        <StackItem size="fill">
          <ScrollableArea label="Ärendet" height="100%" paddingInline={inset} paddingBlockEnd={inset}>
            {read}
          </ScrollableArea>
        </StackItem>
        {under}
      </VStack>
    );
  return (
    <VStack
      as="article"
      gap={6}
      padding={inset}
      tabIndex={-1}
      aria-label={`Ärende: ${thread.title}`}
      id={`${idBase}-${thread.id}`}
    >
      {head}
      <Divider />
      {read}
      {under}
    </VStack>
  );
}

/**
 * The work item as a page (D126 rule 1, `/items/<threadId>`, the `work-item-detail` template, boards Ärende and
 * StatusPanel): in the header the way back (to where the person came from when Clew can name it, else Att göra) with
 * the source beside it, the title as the page's heading with when it is due while it is the person's to decide, and the
 * buttons or the status notice directly under it; the read in the column; the facts under "Uppgifter" in the end panel,
 * 340 px beside the column, and as the read's first section at 1024 px and below and while the assistant's pane stands
 * beside the page (`FactsInColumn`, D136 item 9, board AskArende). The corner's "Fråga AI" opens the assistant's pane
 * about the item (`itemPageSubject`, D138); the item's own buttons have no way to ask here. The page scrolls as one,
 * its title and buttons with the read (D130 item 8 as amended 2026-11-21); beside the assistant's pane it keeps its
 * header while the read scrolls, and on a short screen nothing is pinned (1.4.10).
 */
export function WorkItemPage({
  thread,
  back,
  onChange,
}: {
  thread: Thread;
  back: { label: string; href: string };
  onChange: (thread: Thread) => void;
}) {
  const item = useWorkItem(thread, onChange);
  // The page opens on its heading (2.4.3), once per item: what the person came for.
  useEffect(() => {
    const frame = requestAnimationFrame(() => item.title.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [thread.id]);
  const actions = (
    <ActionRow
      thread={thread}
      actions={item.actions}
      readHref={item.readHref}
      omit={item.omit}
      titleRef={item.title}
      reviewShown={item.rowsShown}
    />
  );
  const day = today();
  // The one page frame (D126): the way back with the source beside it, the title with when it is due, the buttons or
  // the notice directly under it, the read in the column and the facts in the end panel; at 1024 px and below, and while
  // the assistant's pane has the end slot, the read places the facts itself, first.
  return (
    <PageFrame
      ask={{ subject: itemPageSubject(thread) }}
      back={back}
      trail={
        <Text type="supporting" color="secondary">
          {sourceLine(item.mark, item.own)}
        </Text>
      }
      title={thread.title}
      titleRef={item.title}
      status={dueBadge(thread, day, item.actions.status)}
      below={
        <VStack gap={4}>
          {!item.notice && actions}
          <Notes thread={thread} item={item} status={item.actions.status} />
        </VStack>
      }
      label="Ärendet"
      scrollTabStop
      facts={
        <VStack gap={4}>
          <Heading level={3} accessibilityLevel={2}>
            Uppgifter
          </Heading>
          <Facts thread={thread} item={item} />
        </VStack>
      }
      factsAbove={false}
    >
      {/* The sections are the page's second level, drawn at the size the board gives them (board Ärende). */}
      <FactsInColumn query={narrowPageQuery}>
        {inColumn => (
          <Read
            thread={thread}
            item={item}
            level={2}
            gap={8}
            idBase="item"
            noticeActions={actions}
            facts={inColumn ? <Facts thread={thread} item={item} columns="multi" /> : undefined}
          />
        )}
      </FactsInColumn>
    </PageFrame>
  );
}
