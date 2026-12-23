import {
  cardKind,
  daysUntil,
  isSnoozed,
  isStandingItem,
  snoozeWhen,
  stockholmDate,
  streamGroup,
  unresolvedExecution,
  type AskValues,
  type CardAction,
  type SystemMark,
  type Thread,
} from '@clew/contracts';
import { weekNumber } from '@clew/calendar/dates';
import { STATUS, statusDot } from '@clew/ui/status-words';
import type { Groups } from './stream';
import { executionKind } from './execution-status';
import { DOT } from './dot';
import { settlingUntil } from './mutations';
import { wayBack } from './person-address';
import { ASK_PARAM } from './panel-address';

/**
 * Att göra (D112 item 3): the queue's piles, named as the address names them (D43). Behöver dig is the first and is
 * left out of the address. What the person set aside (Inte nu, D28) waits like what waits on others and comes back by
 * itself, so it is listed under Väntar på andra with its own state; the canvas draws no fourth pile.
 */
export type TodoTab = 'needs-you' | 'waiting' | 'done';
export const todoTabs: readonly TodoTab[] = ['needs-you', 'waiting', 'done'];
export const tabTitle: Record<TodoTab, string> = {
  'needs-you': 'Behöver dig',
  waiting: 'Väntar på andra',
  done: 'Klart',
};
/** The shorter word a phone's strip uses (board PhoneInbox: "Väntar"), so the three fit at 320 px. */
export const tabWord: Record<TodoTab, string> = { 'needs-you': 'Behöver dig', waiting: 'Väntar', done: 'Klart' };
/** An address's tab; `snoozed`, Hem's old Inte nu tab, is now part of Väntar på andra. */
export const tabOf = (value: string | null): TodoTab =>
  value === 'snoozed' ? 'waiting' : todoTabs.includes(value as TodoTab) ? (value as TodoTab) : 'needs-you';

/**
 * Where Att göra keeps its state (D43): the pile, the system and the chosen work item. The filter's words are not here:
 * what a person types stays out of every address (D100 item 5).
 */
export interface TodoState {
  tab?: TodoTab;
  area?: string | null;
  item?: string | null;
}
const TODO_KEYS: Record<keyof TodoState, string> = { tab: 'tab', area: 'area', item: 'item' };
/**
 * `/todo` with `next` applied over `search`; whatever else the address holds (a review over the page) is kept. An item
 * opened in the reading pane takes the end slot from the assistant's pane (D141 rule 5), so the address lets go of it
 * (`ask`): closing the item leaves the queue as it was before the pane was opened.
 */
export function todoHref(next: TodoState, search: URLSearchParams | string = ''): string {
  const q = new URLSearchParams(search);
  for (const key of Object.keys(next) as (keyof TodoState)[]) {
    const value = next[key];
    if (value === undefined) continue;
    if (value === null || value === '' || (key === 'tab' && value === 'needs-you')) q.delete(TODO_KEYS[key]);
    else q.set(TODO_KEYS[key], value);
  }
  if (next.item) q.delete(ASK_PARAM);
  const s = q.toString();
  return s ? `/todo?${s}` : '/todo';
}
/**
 * The work item as a page (D112 item 4): `/items/<threadId>`, with `from` the address it was opened from, for the way
 * back, as a person's page keeps it (`person-address.ts`): a path inside Clew with its own search, never a `from` of its own.
 */
export function itemPageHref(threadId: string, from?: string | null): string {
  const back = wayBack(from);
  return `/items/${encodeURIComponent(threadId)}${back ? `?from=${encodeURIComponent(back)}` : ''}`;
}

/**
 * The work item that stands open at an address: its own page (`/items/<id>`) or Att göra with it picked
 * (`/todo?item=<id>`), else null. An answer beside it draws no row that leads to it: the person is already there (the
 * product owner, 2026-11-20).
 */
export function openItemId(pathname: string, search: string): string | null {
  const page = /^\/items\/([^/]+)\/?$/.exec(pathname);
  if (page) return decodeURIComponent(page[1]!);
  return pathname === '/todo' ? new URLSearchParams(search).get('item') : null;
}

/**
 * Where an address of Hem from before D112 leads, or null when it is Hem's own: Hem's tabs (`tab`) and area (`area`)
 * are Att göra's, and a card that came with them is the work item there. A work item alone in Hem's address (`card`)
 * is Hem's own: it is open in the panel beside Hem (D112, amended 2026-11-12). What lies over the card (its review, a
 * read unfolded in it, a view opened from one of its rows) goes along to Att göra.
 */
export function todoFromHem(search: URLSearchParams | string): string | null {
  const from = new URLSearchParams(search);
  const card = from.get('card'),
    tab = from.get('tab'),
    area = from.get('area');
  if (!tab && !area) return null;
  const q = new URLSearchParams();
  const tabbed = tab ? tabOf(tab) : 'needs-you';
  if (tabbed !== 'needs-you') q.set('tab', tabbed);
  if (area) q.set('area', area);
  if (card) q.set('item', card);
  for (const key of ['review', 'step', 'open-card', 'open-action', 'open', 'open-title', 'open-input', 'via']) {
    const value = from.get(key);
    if (value !== null) q.set(key, value);
  }
  const s = q.toString();
  return s ? `/todo?${s}` : '/todo';
}

/**
 * Whether a work item comes from Clew itself (an owned domain, such as introduction and leaving, D124): its system is
 * among the person's systems (`/api/areas`, `systems`) with no ordinal, which is how the registry marks Clew's own (a
 * core connector or a bundled row, `Registry.ordinal`). Such an item names no source, on its row or in its source line:
 * "Clew" is not a system the person goes to (the product owner, 2026-11-14). False while the systems are unknown.
 */
export const fromClewItself = (
  thread: Pick<Thread, 'connector'>,
  systems: readonly Pick<SystemMark, 'connector' | 'ordinal'>[] | undefined,
): boolean => !!systems?.some(s => s.connector === thread.connector && s.ordinal === null);

/** The queue in the order Hem's groups had it (D34): what is due, what comes later, the proposals, the notices. */
export const needsYouOf = (g: Groups): Thread[] => [...g.nu, ...g.senare, ...g.foreslar, ...g.kannedom];
/** What waits: on someone else first, then what the person set aside, each in the stream's order. */
export const waitingOf = (g: Groups): Thread[] => [...g.waiting, ...g.snoozed];
/** What is done or set aside for good, the newest first: the person's cards, not their conversations. */
export const doneOf = (threads: readonly Thread[]): Thread[] =>
  threads
    .filter(t => t.kind === 'pushed' && t.state !== 'open' && !unresolvedExecution(t))
    .sort((a, b) => (b.handledAt ?? b.updatedAt).localeCompare(a.handledAt ?? a.updatedAt));

/** The execute a work item marks as the person's read receipt (D112, amended 2026-11-11), when it has one. */
export const receiptAction = (thread: Pick<Thread, 'actions'>): CardAction | undefined =>
  thread.actions.find(a => a.kind === 'execute' && !!a.acknowledgement);

/** A text as its paragraphs: a blank line ends one, a single line break is a space within it. */
export const paragraphsOf = (text: string): string[] =>
  text
    .split(/\n[^\S\n]*\n/)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/**
 * A notice (D112, amended 2026-11-12): a work item whose execute is the person's read receipt. What the person is asked
 * to read is its text, the source's `summary`, which leads the item as paragraphs, and the item's first read that leads
 * out of Clew (`target: 'link'`) is the way to the whole of it, drawn after the text. Null for every other work item.
 */
export function noticeOf(thread: Pick<Thread, 'actions' | 'summary'>): {
  paragraphs: string[];
  out: CardAction | undefined;
} | null {
  if (!receiptAction(thread)) return null;
  return {
    paragraphs: paragraphsOf(thread.summary),
    out: thread.actions.find(a => a.kind === 'read' && a.target === 'link'),
  };
}

/**
 * The answer a standing task of the assistant's left (D176 item 9): the summary of its work item, which the item leads
 * with under "Svar", as Markdown the model wrote. Null for every other item, and for one whose answer the reader may not
 * have again (D150: the server then sends its summary empty).
 */
export const standingAnswerOf = (thread: Pick<Thread, 'kind' | 'connector' | 'topic' | 'summary'>): string | null =>
  isStandingItem(thread) && thread.summary.trim() ? thread.summary : null;

/**
 * What the assistant filled in for an action of the item (D112 item 8): the answers of the newest draft of that action
 * among the item's messages, for the asks the action has now. The item's form opens with them wherever the item is
 * read (product owner, 2026-12-12), and the person can change every one. Empty when nothing was drafted.
 */
export const preparedAnswers = (
  thread: Pick<Thread, 'id' | 'messages'>,
  action: { id: string; path?: { asks?: readonly { property: string }[] } | null },
): AskValues => {
  const draft = [...thread.messages]
    .reverse()
    .map(m => m.meta?.draft)
    .find(d => d?.kind === 'action' && d.threadId === thread.id && d.actionId === action.id);
  const asked = new Set((action.path?.asks ?? []).map(ask => ask.property));
  return Object.fromEntries(Object.entries(draft?.values ?? {}).filter(([key]) => asked.has(key)));
};

const sameWords = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim().toLocaleLowerCase('sv-SE') === b.replace(/\s+/g, ' ').trim().toLocaleLowerCase('sv-SE');
/**
 * Whether a work item's rows say anything the item does not already say (D112, amended 2026-11-12). They do unless the
 * item has one row and that row is the item itself: its label is the item's title, it cannot be chosen, it names no
 * person or unit, and it has no detail. Such a row only repeats the heading, so "Rader" is not drawn; any row with a fact
 * of its own (a detail, a subject, a choice) is drawn, and so are two rows or more.
 */
export function rowsSaySomething(thread: Pick<Thread, 'title' | 'items' | 'receipt' | 'actions'>): boolean {
  // After a decision the source's rows are the receipt, even when the original work item had no rows. A notice's one
  // receipt row is the person's read receipt, which the receipt's own notice already says, so it is no section of its own.
  const receipt = thread.receipt?.rows.length ?? 0;
  if (receipt > 1 || (receipt === 1 && !receiptAction(thread))) return true;
  if (thread.items.length !== 1) return thread.items.length > 1;
  const [only] = thread.items;
  return !(sameWords(only!.label, thread.title) && !only!.selectable && !only!.subject && !only!.detail.trim());
}

export type DotVariant = 'success' | 'warning' | 'error' | 'accent' | 'neutral';
/** What a row says about the work item, each from the thread itself: nothing here is guessed. */
export interface RowFacts {
  /** Where the item stands, as a dot and its word. */
  state: { variant: DotVariant; label: string };
  /** When it is due, where it has a day: today, a weekday this week, the week number after that. */
  due: { variant: 'error' | 'warning' | 'neutral'; label: string } | null;
  /** Why it is here: the source's reason, what it waits on, when it comes back, or what was done. */
  why: string;
}
const capital = (s: string) => (s ? s[0]!.toLocaleUpperCase('sv-SE') + s.slice(1) : s);
const weekday = (date: string) =>
  new Intl.DateTimeFormat('sv-SE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));

/** The same calendar deadline drives a row's badge and the queue's overdue total. */
export function openDeadline(thread: Pick<Thread, 'state' | 'deadline'>, today: string) {
  if (thread.state !== 'open' || !thread.deadline) return null;
  const date = thread.deadline.slice(0, 10);
  return { date, days: daysUntil(date, today) };
}

/**
 * Whether an item is counted as late (Att göra's "Försenade"): open with a day before today, and with an answer of the
 * person's to give. An item that asks for none (`asksNoAnswer`) has a last day, which is no answer's and is never late.
 */
export const isOverdue = (thread: Thread, today: string): boolean =>
  (openDeadline(thread, today)?.days ?? 0) < 0 && !asksNoAnswer(thread);

/** The due badge (boards Inbox and Main): "I dag" in red, a day this week in yellow, a later week in grey. */
export function dueOf(thread: Thread, today: string): RowFacts['due'] {
  const deadline = openDeadline(thread, today);
  if (!deadline) {
    const reminded = thread.state === 'open' && !!thread.remindedAt && stockholmDate(thread.remindedAt) === today;
    return reminded ? { variant: 'warning', label: 'Påminnelse' } : null;
  }
  const { date, days } = deadline;
  if (days < 0) return { variant: 'error', label: 'Försenad' };
  if (days === 0) return { variant: 'error', label: 'I dag' };
  if (days === 1) return { variant: 'warning', label: 'I morgon' };
  if (days < 7) return { variant: 'warning', label: capital(weekday(date)) };
  return { variant: 'neutral', label: `Vecka ${weekNumber(date)}` };
}

/**
 * An open work item that is the person's and has no decision of theirs to make: it offers at least one action and
 * every one is a read, it holds no proposal, nothing on it has been decided or sent (no execution, no receipt), it
 * waits on nobody and is not set aside. A review needs an execute, so there is none. Such an item ends by itself, when
 * its source stops raising it, or by the person's Inte nu or Avfärda. An item with no action at all is a notice of
 * something that happened ("till kännedom") and stays as it was.
 */
export function nothingToDecide(thread: Thread, now: string): boolean {
  return thread.state === 'open' && !thread.waitingOn && !isSnoozed(thread, now) && asksNoAnswer(thread);
}
/**
 * The same item wherever it stands (waiting on someone the person said they asked, D139, set aside, or closed): it
 * offers at least one action and every one is a read, holds no proposal, and nothing on it was decided or sent. Its day
 * is never an answer's, so nothing about it says "Svara senast" or that it is late.
 */
export function asksNoAnswer(thread: Thread): boolean {
  return (
    !thread.execution &&
    !thread.receipt &&
    thread.proposals.length === 0 &&
    thread.actions.length > 0 &&
    thread.actions.every(a => a.kind === 'read')
  );
}
/**
 * What an item with nothing to decide says where another item says when its answer is due (the badge by its title, the
 * badge at the end of its row, the Status column's words): the source's reason ("Har gått ut", "Saknas"), in the colour
 * its day gives it, or the warning of Behöver dig where it has no day. A reason longer than a badge holds is a sentence
 * and is said where sentences are (the row's line, "Varför ser jag detta?"): null.
 */
export const REASON_MARK_MAX = 32;
export function reasonMark(thread: Thread, today: string): NonNullable<RowFacts['due']> | null {
  const reason = thread.trigger.reason.trim().replace(/\.$/, '');
  if (!reason || reason.length > REASON_MARK_MAX) return null;
  return { variant: dueOf(thread, today)?.variant ?? 'warning', label: reason };
}

/** The words of an item that waits on someone: its state's, and the start of its reason, which names whom. */
const WAITS_ON = 'Väntar på';
const WAITING_ON_OTHERS = `${WAITS_ON} andra`;

/**
 * Where the item stands: an action on its way or in doubt first, in the status vocabulary's word (D126 item 13), so a
 * row on Hem says what the item's notice says; then the pile, then what kind of thing it is (D34).
 */
export function stateOf(thread: Thread, now: string, today: string): RowFacts['state'] {
  const executed = executionKind(thread.execution);
  if (executed && unresolvedExecution(thread)) return { variant: statusDot(executed), label: STATUS[executed].word };
  if (thread.state === 'handled') return { variant: 'success', label: 'Klart' };
  if (thread.state === 'dismissed') return { variant: 'neutral', label: 'Avfärdat' };
  // A reminder that was stopped needs a hand (reliability roadmap, phase 5A): said on the row, as the card says it.
  if (thread.timers?.some(t => t.state === 'blocked')) return { variant: 'error', label: 'Påminnelsen stoppad' };
  if (isSnoozed(thread, now)) return { variant: 'neutral', label: 'Inte nu' };
  if (thread.waitingOn) return { variant: 'neutral', label: WAITING_ON_OTHERS };
  if (thread.remindedAt && stockholmDate(thread.remindedAt) === today)
    return { variant: 'warning', label: 'Påminnelse' };
  // Nothing to decide: nothing is to be done by a day, so the row says only where the item is, the pile's word.
  if (nothingToDecide(thread, now)) return { variant: 'warning', label: STATUS['needs-you'].word };
  const kind = cardKind(thread);
  if (kind === 'forslag') return { variant: 'accent', label: 'Förslag' };
  if (kind === 'handelse') return { variant: 'neutral', label: 'Till kännedom' };
  return streamGroup(thread, today) === 'nu'
    ? { variant: 'error', label: 'Ska göras i dag' }
    : { variant: 'warning', label: 'Ska göras' };
}

/**
 * The why line: the receipt's headline once done, else what the item waits on or when it comes back, else the reason.
 * A reminder that waits to be scheduled says so after it, never that it will remind, and not inside the settle window
 * of the person's own action, where a queued timer is not drawn (D64 item 2). A reason of nothing but spaces is no
 * reason: the line then holds only what there is, never a separator with nothing beside it.
 */
export function whyOf(thread: Thread, now: string): string {
  const base = (
    thread.receipt
      ? thread.receipt.headline.trim().replace(/\.$/, '')
      : thread.state === 'open' && thread.snoozedUntil && isSnoozed(thread, now)
        ? `Tillbaka ${snoozeWhen(thread.snoozedUntil, now)}`
        : thread.waitingOn
          ? `${WAITS_ON} ${thread.waitingOn}`
          : thread.trigger.reason.trim().replace(/\.$/, '')
  ).trim();
  return [base, queuedReminderOf(thread, now)].filter(Boolean).join(DOT);
}

/**
 * "påminnelsen väntar på schemaläggning" while a reminder waits to be scheduled and none is stopped, outside the settle
 * window of the person's own action (D64 item 2); else nothing. Only the why line says it (`whyOf`), after its reason.
 */
function queuedReminderOf(thread: Thread, now: string): string | null {
  const queued =
    !thread.timers?.some(t => t.state === 'blocked') &&
    !!thread.timers?.some(t => t.state === 'queued') &&
    settlingUntil(thread.id) <= Date.parse(now);
  return queued ? 'påminnelsen väntar på schemaläggning' : null;
}

/**
 * A source the cards come from that has not been read yet (D8): said where the work is drawn, so an empty pile is never
 * taken for nothing to do. Null when every source has answered once. A source that does not answer is said on its own
 * rows and in the empty pile instead (`silent-sources.tsx`, D116 amended 2026-11-12), not in a sentence over the list.
 */
export function sourcesNotice(sources: readonly { lastSuccess: string | null; error: string | null }[] | undefined) {
  if (!sources?.some(s => !s.lastSuccess && !s.error)) return null;
  return 'Källorna kontrolleras. Sparade uppgifter visas under tiden.';
}

/** A row's facts. A due badge that only repeats the state's word ("Påminnelse" beside "Påminnelse") is left out. */
export const rowFacts = (thread: Thread, now: string, today: string): RowFacts => {
  const state = stateOf(thread, now, today);
  // Nothing to decide (the product owner, 2026-11-20: "yes the rows should follow too"): no row says an answer is late.
  // The badge says the source's reason, once, so the line does not; a reason too long for a badge stays in the line.
  // While such an item waits or is set aside its line says that, and the badge still says the reason, never the day.
  if (thread.state === 'open' && asksNoAnswer(thread)) {
    const reason = reasonMark(thread, today);
    return { state, due: reason, why: reason && nothingToDecide(thread, now) ? '' : whyOf(thread, now) };
  }
  const due = dueOf(thread, today);
  return { state, due: due?.label === state.label ? null : due, why: whyOf(thread, now) };
};
/**
 * A row's supporting line: the state in words, then why the item is here ("Ska göras i dag · Ansökan kom 10 november kl.
 * 16:40"), so two states never differ by the dot's colour alone (WCAG 1.4.1). The no-break space keeps the separator
 * with the state when the line wraps; without a reason the state stands alone. An item that waits, on someone or on
 * its source, already says its state in its reason, with what it waits on ("Väntar på skyddsombudet", "Väntar på
 * källans besked"), so that line stands as it is.
 */
export const rowLine = (facts: RowFacts): string =>
  !facts.why
    ? facts.state.label
    : facts.state.label.startsWith(WAITS_ON) && facts.why.startsWith(`${WAITS_ON} `)
      ? facts.why
      : `${facts.state.label}${DOT}${facts.why}`;

/**
 * What the rail's dot says about a conversation (D112 item 1), only where the data holds it: the answer being written
 * now, or a card the assistant drafted in it that still waits for the person's decision. Anything else draws no dot.
 */
export function conversationState(
  conversation: Thread,
  threads: readonly Thread[],
  answering: string | null,
): { variant: DotVariant; label: string } | null {
  if (answering === conversation.id) return { variant: 'accent', label: 'Svarar' };
  const draft = [...conversation.messages].reverse().find(m => m.role === 'assistant')?.meta?.draft;
  const card = draft ? threads.find(t => t.id === draft.threadId) : undefined;
  if (card && card.state === 'open' && !card.waitingOn) return { variant: 'warning', label: 'Väntar på dig' };
  return null;
}
