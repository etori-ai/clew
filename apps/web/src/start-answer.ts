import { refreshRefusal, rowMark, stockholmDate, viewRows } from '@clew/contracts';
import type { EvidenceRead, MessageMeta, Thread, ThreadMessage, View, ViewRef } from '@clew/contracts';
import { answerCard, type ViewRows } from './answer-card';
import { counted, shortDay } from './components/views/panel-labels';
import { isSide } from './conversation-about';
import { actedItems } from './receipt-state';

/**
 * The answer under Hem's line (D138 item 9): what the card draws of a conversation asked there, decided without
 * reading anything. The card shows the newest exchange only; the earlier ones are in the conversation. This file
 * imports nothing of the page, so a unit test loads it on its own.
 */

/** One question and the answer written to it, if one is. */
export interface Exchange {
  question: ThreadMessage;
  answer: ThreadMessage | null;
}

/**
 * The newest exchange of a conversation: its last question and the answer after it. What was said in the panel of
 * another system's assistant beside the conversation (D128) is that panel's, as it is in the transcript, so it is never
 * the newest exchange here. Null for a conversation with no question in it.
 */
export function newestExchange(messages: readonly ThreadMessage[]): Exchange | null {
  const said = messages.filter(m => !isSide(m));
  for (let at = said.length - 1; at >= 0; at--) {
    const m = said[at]!;
    if (m.role !== 'user') continue;
    return { question: m, answer: said.slice(at + 1).find(x => x.role === 'assistant') ?? null };
  }
  return null;
}

/**
 * The exchange right before the one the card draws, for the fold over the newest question (the product owner's plan of
 * 2026-12-18, step 2): while a follow-up is on its way (`onWay`) the conversation's newest, whose answer has just left
 * the card, else the one before it. None where there is no earlier question, or where it has no written answer.
 */
export function previousExchange(
  messages: readonly ThreadMessage[],
  onWay: boolean,
): { question: ThreadMessage; answer: ThreadMessage } | null {
  const newest = newestExchange(messages);
  const before =
    onWay || !newest
      ? newest
      : newestExchange(
          messages.slice(
            0,
            messages.findIndex(m => m === newest.question),
          ),
        );
  return before?.answer ? { question: before.question, answer: before.answer } : null;
}

/**
 * Whether an answer offers "Uppdatera svaret" (D181 item 10): the server would take it (`refreshRefusal`), and no message
 * of the conversation is already its refresh (`refreshOf`). An answer refreshed once keeps its mark and its line, which
 * are still true of it; the newest answer of the chain is the one to refresh.
 */
export const refreshable = (thread: Pick<Thread, 'kind' | 'messages' | 'askedBeside'>, answerId: string): boolean =>
  refreshRefusal(thread, answerId) === null && !thread.messages.some(m => m.meta?.refreshOf === answerId);

/** From how many characters an answer's own words are taken to push the follow-up field away (`leadsToFollowUp`). */
const LONG_ANSWER = 900;
/**
 * Whether the card on Start offers the way to its follow-up field near its top ("Till följdfrågan"; plan step 6): where
 * the answer holds what makes the card long, decided from what it holds and never by measuring the card. That is
 * anything under "Underlag", work items it names, another assistant's answer beside its own, or a long text.
 */
export function leadsToFollowUp(answer: ThreadMessage | null, items = 0): boolean {
  const meta = answer?.meta;
  if (!answer || meta?.withheld) return false;
  return (
    items > 0 ||
    !!(
      meta?.evidence?.length ||
      meta?.reads?.length ||
      meta?.view ||
      meta?.materialSteps?.length ||
      meta?.sources?.length ||
      meta?.consulted?.length
    ) ||
    answer.body.length > LONG_ANSWER
  );
}

/**
 * Whether a written answer draws what it rests on under "Underlag" (`groundsOf`), in the room it stands in: always in
 * the card on Start, and on the conversation's page where the answer kept its reads with their inputs
 * (`MessageMeta.evidence`), so the page gives the same account as the card. An answer from before that is drawn on the
 * page as it always was, with its calls and its one view; the narrow pane keeps its row to the conversation's page.
 */
export const drawsUnderlag = (meta: MessageMeta | undefined, room: 'page' | 'pane' | 'aside' | 'card'): boolean =>
  room === 'card' || (room === 'page' && !!meta?.evidence);

/**
 * Whether a view's own page holds anything a read's fold does not already show, so that a way there leads to something
 * (plan step 2). A list or a table: rows left out of the fold (cut at `limit`, not named by the answer, or `omitted` by
 * a read of Clew's own), or the list's own search and filters. A record, a detail and a document have a page of their
 * own with their actions, or are read there in full. Key figures, a series, an activity and a text are drawn whole.
 */
export function pageHoldsMore(view: View, output: unknown, rows: ViewRows | undefined, limit: number): boolean {
  if (view.kind === 'table' || view.kind === 'list') {
    if (view.input) return true;
    const all = viewRows(view, output) ?? [];
    const omitted = 'rowViews' in view && view.rowViews ? (output as { omitted?: unknown } | null)?.omitted : undefined;
    if (typeof omitted === 'number' && omitted > 0) return true;
    const marks = rows?.show === 'named' ? rows.marks : undefined;
    return all.length > (marks ? all.filter(row => marks.includes(rowMark(view, row))).length : limit);
  }
  return view.kind === 'record' || view.kind === 'detail' || view.kind === 'document';
}

/**
 * The line over the question in the card: that it is an answer ("Svar"). An answer another system's assistant wrote
 * names that assistant instead, as the transcript does over it. What the answer read is not listed here: it is drawn in
 * the answer under "Underlag" (`otherReads`; the product owner, 2026-12-18, review
 * `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`), where a title phrased as a question no longer
 * reads as part of a sentence.
 */
export function answerEyebrow(answer: ThreadMessage | null): string {
  const other = answer?.meta?.handover && !answer.meta.handover.failed ? answer.meta.handover : null;
  return other ? `Svar från ${other.name} i ${other.source}` : 'Svar';
}

/**
 * A read an answer made that is drawn as a row under "Underlag": named, never unfolded (`otherReads`, and `groundsOf`
 * for a read that cannot be opened again).
 */
export interface OtherRead {
  capability: string;
  /** The title the transcript names the read by. */
  title: string;
  /** How many rows it answered, as the turn counted them; absent where the turn kept no count, or the read failed. */
  rows?: number;
  /** None of the turn's reads of this capability answered. */
  failed: boolean;
}

/**
 * The reads an answer rests on besides the view the card draws open or folded (`drawn`, the capability of
 * `MessageMeta.view`), each a row under "Underlag" in the answer on Start (the product owner, 2026-12-18): one per
 * capability, in the order the turn first read it (D122 item 8, `MessageMeta.reads`). A turn from before the reads were
 * kept has its view, unless it kept material steps, whose chart is a step of the material and never a read, as the
 * transcript's calls have it. A read with no title the person would know (`titleOf`, else the turn's view's own title)
 * is left out, as the transcript names it "Läste" alone. A capability failed only when none of its reads answered; its
 * count is the last answered read's. These are the rows of an answer written before its reads were kept with their
 * inputs (`MessageMeta.evidence`, `groundsOf`): `reads` keeps the capability and the counts, never an input, so none of
 * them can be read again, and they are named, never unfolded.
 */
export function otherReads(
  meta: MessageMeta | undefined,
  titleOf: (capability: string) => string | undefined,
  drawn?: string,
): OtherRead[] {
  const reads = meta?.reads ?? (meta?.view && !meta.materialSteps ? [{ capability: meta.view.capability }] : []);
  const rows: OtherRead[] = [];
  for (const read of reads) {
    if (read.capability === drawn) continue;
    const title =
      titleOf(read.capability) ?? (meta?.view?.capability === read.capability ? meta.view.title : undefined);
    if (!title) continue;
    let row = rows.find(r => r.capability === read.capability);
    if (!row) {
      row = { capability: read.capability, title, failed: true };
      rows.push(row);
    }
    if ('failed' in read && read.failed) continue;
    row.failed = false;
    if ('rows' in read && read.rows !== undefined) row.rows = read.rows;
    else delete row.rows;
  }
  return rows;
}

/**
 * What the page knows of a read, from the reads the person may open (`/api/areas`, `views`) and the systems' marks: the
 * title the transcript names it by, whether it declares how it is drawn (D38, the catalogue gives its view's kind), and
 * the word of the system it goes to.
 */
export interface ReadsKnown {
  titleOf: (capability: string) => string | undefined;
  declares: (capability: string) => boolean;
  systemOf: (capability: string) => string | undefined;
}

/** One entry under "Underlag" (`groundsOf`), in the order it is drawn. */
export type Ground =
  | {
      kind: 'fold';
      /** Stable for the answer: a fold the person opened keeps its state while the catalogue arrives. */
      key: string;
      /** The read as a view: its capability, the input it was asked with, its title and its system. */
      view: ViewRef;
      /** What its line counts before it is read, and which rows it draws (`MessageMeta.viewRows`, `answerCard`). */
      rows?: ViewRows;
      /** Open from the start, and read at once; any other fold is read only once the person unfolds it. */
      open: boolean;
      /** The view the turn recorded (`MessageMeta.view`). */
      recorded: boolean;
      /** The days its input names, where another entry is a read of the same capability. */
      days?: string;
    }
  | {
      kind: 'row';
      key: string;
      read: OtherRead;
      system?: string;
      days?: string;
      /** The way to the whole read of the view the turn recorded stands at its end (`answerCard` `button`). */
      button: boolean;
      /** A read that did not answer the turn and was kept with its input: the person may try it again where it stands. */
      again?: ViewRef;
    };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** An input with its keys in one order, so two inputs that differ only in the order of their keys are the same. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(k => [k, canonical((value as Record<string, unknown>)[k])]),
        )
      : value;
/** Whether two reads' inputs ask for the same thing, whatever the order of their keys. */
export const sameInput = (a: Record<string, unknown>, b: Record<string, unknown>): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
/**
 * The days an input names, as a row's line writes a day ("3 nov. 2026", `shortDay`), in the order of their keys; none
 * where it names none. Only a calendar day is said: an id or a search a person typed is never printed from an input.
 */
function daysOf(input: Record<string, unknown> | undefined): string | undefined {
  const days = Object.keys(input ?? {})
    .sort()
    .map(k => input![k])
    .filter((v): v is string => typeof v === 'string' && ISO_DAY.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)))
    .map(shortDay);
  return days.length ? days.join(', ') : undefined;
}

/**
 * What "Underlag" draws of the reads an answer rests on, on Start and on the conversation's page alike
 * (`drawsUnderlag`; the product owner, 2026-12-18 and 2026-12-21: every read an answer rests on can be opened under the
 * answer), decided without reading anything.
 *
 * An answer that kept its reads with their inputs (`MessageMeta.evidence`) has one entry per read, the view the turn
 * recorded first and the others in the order the turn made them, each read the catalogue names (`known.titleOf`; the view the turn recorded is named by its own title where
 * the catalogue does not). A read that answered, was kept with its input and declares its view is a fold, read as the
 * person only once they unfold it, its line saying what the turn counted; any other is a row that names it, or says it
 * could not be read. The read equal to the view the turn recorded (`MessageMeta.view`, the same capability and input
 * whatever the order of its keys) is that view's fold, as `answerCard` has it: open and read at once for the newest
 * answer, folded for an older one, folded with the whole read where the answer is about rows it does not name (`show:
 * 'none'`), and a row with the way to the whole read at its end where the view is not declared. A view the turn recorded
 * that equals no read (a chart of the working material, a read whose input was too long to keep) is drawn first, as
 * before, and a read of its capability kept without its input is taken as that view's. Where two entries are reads of
 * one capability, each line says the days its input names, so the two can be told apart.
 *
 * An answer written before the inputs were kept draws what it always has: the view the turn recorded as a fold, every
 * other read a row (`otherReads`).
 */
export function groundsOf(meta: MessageMeta | undefined, latest: boolean, known: ReadsKnown): Ground[] {
  const card = answerCard(meta, latest);
  const view = meta?.view;
  const titleOf = (capability: string) =>
    known.titleOf(capability) ?? (view?.capability === capability ? view.title : undefined);
  if (!meta?.evidence) {
    const folded = card && card.kind !== 'button' ? card : undefined;
    return [
      ...(folded
        ? [
            {
              kind: 'fold' as const,
              key: `view:${folded.view.capability}`,
              view: folded.view,
              ...(folded.rows ? { rows: folded.rows } : {}),
              open: folded.kind === 'open',
              recorded: true,
            },
          ]
        : []),
      ...otherReads(meta, known.titleOf, folded?.view.capability).map(read => {
        const system = known.systemOf(read.capability);
        return {
          kind: 'row' as const,
          key: `read:${read.capability}`,
          read,
          ...(system ? { system } : {}),
          button: card?.kind === 'button' && card.view.capability === read.capability,
        };
      }),
    ];
  }
  const evidence = meta.evidence.map((read, at) => ({ read, at })).filter(({ read }) => !!titleOf(read.capability));
  const isView = (read: EvidenceRead) =>
    !!view && !read.failed && !!read.input && read.capability === view.capability && sameInput(read.input, view.input);
  const primary = evidence.find(({ read }) => isView(read))?.read;
  // The view's card where no read is the view, drawn first as before.
  const first = !primary && card && card.kind !== 'button' ? card : undefined;
  // A read of the card's capability kept without its input is taken as the card's own, once.
  let taken = !first;
  // The way to the whole read of a view the answer does not draw (`button`): at the end of the view's own row, else of
  // the first row of its capability; none where the view's read is a fold.
  const buttoned = card?.kind === 'button' ? card : undefined;
  let button = !!buttoned && !(primary && buttoned.view.declared);
  const drawn: { ground: Ground; input?: Record<string, unknown> | undefined }[] = first
    ? [
        {
          ground: {
            kind: 'fold',
            key: `view:${first.view.capability}`,
            view: first.view,
            ...(first.rows ? { rows: first.rows } : {}),
            open: first.kind === 'open',
            recorded: true,
          },
          input: first.view.input,
        },
      ]
    : [];
  for (const { read, at } of evidence) {
    if (!taken && read.capability === first!.view.capability && !read.input && !read.failed) {
      taken = true;
      continue;
    }
    // A read of Clew's own that found nothing for the assistant may hold something for the person (`modelScope`): its
    // line then claims nothing.
    const unsure = read.modelScope && read.rows === 0;
    const key = `read:${at}:${read.capability}`;
    const title = titleOf(read.capability)!;
    const system = known.systemOf(read.capability);
    if (read === primary && card && (card.kind !== 'button' || card.view.declared)) {
      // The answer is about rows the card would not name (`show: 'none'`): folded, with the whole read once unfolded.
      const rows =
        card.kind === 'button' ? meta.viewRows && { count: meta.viewRows.count, show: 'all' as const } : card.rows;
      drawn.push({
        ground: {
          kind: 'fold',
          key,
          view: card.view,
          ...(rows && !unsure ? { rows } : {}),
          open: card.kind === 'open',
          recorded: true,
        },
        input: card.view.input,
      });
      continue;
    }
    if (read !== primary && read.input && !read.failed && known.declares(read.capability)) {
      drawn.push({
        ground: {
          kind: 'fold',
          key,
          view: { capability: read.capability, input: read.input, title, source: system ?? '', declared: true },
          ...(read.rows !== undefined && !unsure ? { rows: { count: read.rows, show: 'all' as const } } : {}),
          open: false,
          recorded: false,
        },
        input: read.input,
      });
      continue;
    }
    const ends = button && read.capability === buttoned!.view.capability && (!primary || read === primary);
    if (ends) button = false;
    drawn.push({
      ground: {
        kind: 'row',
        key,
        read: {
          capability: read.capability,
          title,
          ...(!read.failed && read.rows !== undefined && !unsure ? { rows: read.rows } : {}),
          failed: !!read.failed,
        },
        ...(system ? { system } : {}),
        button: ends,
        ...(read.failed && read.input && known.declares(read.capability)
          ? {
              again: { capability: read.capability, input: read.input, title, source: system ?? '', declared: true },
            }
          : {}),
      },
      input: read.input,
    });
  }
  // The view the turn recorded leads, as it did when it was the only fold: the rows the answer is about stand right
  // under its words, and the other reads follow in the order the turn made them.
  const lead = drawn.findIndex(({ ground }) => ground.kind === 'fold' && ground.recorded);
  if (lead > 0) drawn.unshift(...drawn.splice(lead, 1));
  // Two reads of one capability are told apart by the days their inputs name.
  const capabilityOf = (g: Ground) => (g.kind === 'fold' ? g.view.capability : g.read.capability);
  return drawn.map(({ ground, input }) => {
    if (drawn.filter(d => capabilityOf(d.ground) === capabilityOf(ground)).length < 2) return ground;
    const days = daysOf(input);
    return days ? { ...ground, days } : ground;
  });
}

/**
 * How many rows a read answered when the answer was written, where that count can be laid beside the same read made
 * again as the person ("Ändrat sedan svaret"; the product owner, 2026-12-21): the answer's own entry for this very read
 * (`MessageMeta.evidence`: the same capability, and the same input whatever the order of its keys), kept with its input
 * and its count, that answered, and that counted what the person's own read holds (no `modelScope`). None where there
 * is no such entry: an answer written before its reads were kept, or whose count is not the person's, claims nothing.
 */
export function answeredRows(
  meta: MessageMeta | undefined,
  read: Pick<ViewRef, 'capability' | 'input'>,
): number | undefined {
  const entry = meta?.evidence?.find(
    e => e.capability === read.capability && !!e.input && sameInput(e.input, read.input),
  );
  return entry && !entry.failed && !entry.modelScope ? entry.rows : undefined;
}

/**
 * Whether the answer's own entry for this read says that a connected system answered it (`EvidenceRead`, no
 * `modelScope`): only such a read is laid beside another (`alsoNamed`).
 */
export const connectedRead = (meta: MessageMeta | undefined, read: Pick<ViewRef, 'capability' | 'input'>): boolean =>
  !!meta?.evidence?.some(
    e => e.capability === read.capability && !!e.input && !e.failed && !e.modelScope && sameInput(e.input, read.input),
  );

/** A read under one answer as the browser has it now, for `alsoNamed`. */
export interface NamedRead {
  key: string;
  capability: string;
  title: string;
  input: Record<string, unknown>;
  view: View;
  output: unknown;
}
/**
 * Which people two reads under one answer both name (plan step 7), by read and by the person key its rows hold: the
 * titles of the other reads that name the same person. Worked out in the browser, from rows the reader has already read
 * and may see, and kept nowhere.
 *
 * Two reads are laid beside each other only where both are lists or tables that declare a person key (`subject`, D97
 * item 6) and both were made with the same input, none included, so that they are about the same thing asked for; two
 * reads of one capability with one input are the same read. The key alone is matched, never a name, and a row without
 * one is nobody. A person who is not in the answer here says nothing: the reads may cover different units.
 */
export function alsoNamed(reads: readonly NamedRead[]): Map<string, Map<string, string[]>> {
  const people = reads.flatMap(read => {
    const { view } = read;
    if ((view.kind !== 'table' && view.kind !== 'list') || view.subject?.entity !== 'person') return [];
    const by = view.subject.key;
    const keys = (viewRows(view, read.output) ?? []).map(row => row[by]);
    return [{ read, keys: new Set(keys.filter((k): k is string => typeof k === 'string' && k !== '')) }];
  });
  const found = new Map<string, Map<string, string[]>>();
  for (const { read, keys } of people) {
    const others = people.filter(
      o => o.read !== read && o.read.capability !== read.capability && sameInput(o.read.input, read.input),
    );
    const named = new Map<string, string[]>();
    for (const key of keys) {
      const titles = others.filter(o => o.keys.has(key)).map(o => o.read.title);
      if (titles.length) named.set(key, [...new Set(titles)]);
    }
    if (named.size) found.set(read.key, named);
  }
  return found;
}

/** What "Ändrat sedan svaret" says over a read drawn again under its answer (`changedSince`). */
export interface Changed {
  /** How many rows the read holds now, in the view's own word: "2 schemalagda". */
  now: string;
  /** How many it held when the answer was written: the bare number. */
  then: string;
  /** The day of each time, where the two fall on different days in Swedish time ("3 nov. 2026"); none on one day. */
  days?: { now: string; then: string };
}

/** The day an instant falls on in Swedish time, or none for what is not an instant. */
const swedishDay = (instant: string) => (Number.isNaN(Date.parse(instant)) ? undefined : stockholmDate(instant));

/**
 * Whether a read drawn again under its answer says "Ändrat sedan svaret", and what (the product owner, 2026-12-21),
 * decided without reading anything: only where the answer kept a count of this very read that can be compared
 * (`answered`, `answeredRows`), the read made now answered with a list or a table, and its count, measured as the turn
 * measured it (`viewRows` of the view the read returned), differs from that count. A read still on its way, one that
 * failed or was refused, a view that is not a list or a table, and an equal count say nothing: an equal count does not
 * prove that nothing changed. `readAt` is when the read drawn now was made, `answeredAt` when the answer was written.
 */
export function changedSince(
  answered: number | undefined,
  read: { view?: View | undefined; output?: unknown } | undefined,
  readAt: number,
  answeredAt: string,
): Changed | null {
  if (answered === undefined || !read?.view) return null;
  const now = viewRows(read.view, read.output)?.length;
  if (now === undefined || now === answered) return null;
  const noun = read.view.kind === 'table' || read.view.kind === 'list' ? read.view.noun : undefined;
  const nowDay = Number.isFinite(readAt) ? swedishDay(new Date(readAt).toISOString()) : undefined;
  const thenDay = swedishDay(answeredAt);
  return {
    now: counted(now, noun),
    then: answered.toLocaleString('sv-SE'),
    ...(nowDay && thenDay && nowDay !== thenDay ? { days: { now: shortDay(nowDay), then: shortDay(thenDay) } } : {}),
  };
}

/**
 * The work items an answer names, as the card draws them, as the rows "Behöver dig" has (D138 item 9): the items it is
 * about (`MessageMeta.cards`), the work items among the rows of a read it names (`MessageMeta.viewItems`: the rows of
 * Att göra the model's answer is about), the item an action it filled in is on, and the item a proposal answer made
 * (the turn's `forslag`); each once, in that order. An item the assistant carried an action out on in the turn is
 * none of them: the answer's receipt says it (`actedItems`).
 */
export function namedItems(meta: MessageMeta | undefined, proposals?: string | null): string[] {
  const acted = actedItems(meta?.acts);
  return [
    ...new Set([
      ...(meta?.cards ?? []),
      ...(meta?.viewItems ?? []),
      ...(meta?.draft ? [meta.draft.threadId] : []),
      ...(proposals ? [proposals] : []),
    ]),
  ].filter(id => !acted.has(id));
}
