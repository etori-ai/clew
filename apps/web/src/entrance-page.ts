import type { EntrancePageReading, EntrancePart, EntranceReadBlock } from '@clew/contracts/entrances';

/**
 * What a guidance page draws (D165 items 3, 8 and 9; canvas boards 12, 12b and 29): its parts and the page's own menu of
 * them, the rule its Markdown's links are held to, where a checklist keeps its ticks in the reader's browser, and the
 * outcome of questions. Pure: no React, no request, no storage of its own (the storage is passed in).
 */
export type PageEntry = EntrancePageReading['blocks'][number];
export type PageBlock = Exclude<PageEntry, EntrancePart>;
export type BlockOf<K extends PageBlock['kind']> = Extract<PageBlock, { kind: K }>;

/**
 * The element id a part's heading has, and what the page's menu and a link to `#<part>` in a text lead to. The part's
 * own id is the editor's word; the prefix keeps it from meeting any other id on the page.
 */
export const partAnchor = (id: string) => `part-${id}`;

/**
 * The page's entries as it draws them: what stands before the first part (`part` null), then each part with the blocks
 * that follow it until the next. A part with no block is still drawn: its heading is a place in the page's menu.
 */
export function partsOf(entries: readonly PageEntry[]): Array<{ part: EntrancePart | null; blocks: PageBlock[] }> {
  const out: Array<{ part: EntrancePart | null; blocks: PageBlock[] }> = [];
  for (const entry of entries) {
    if (entry.kind === 'part') out.push({ part: entry, blocks: [] });
    else if (out.length) out.at(-1)!.blocks.push(entry);
    else out.push({ part: null, blocks: [entry] });
  }
  return out;
}

/**
 * The page's own menu (board 12b): one item per part, by the short name its editor wrote (the heading where the short
 * name is empty), at the second level, leading to the part's heading.
 */
export function pageMenu(entries: readonly PageEntry[]): Array<{ id: string; label: string; level: 2 }> {
  return entries.flatMap(entry =>
    entry.kind === 'part'
      ? [{ id: partAnchor(entry.id), label: entry.short.trim() || entry.heading, level: 2 as const }]
      : [],
  );
}

/**
 * Where a link in a page's text may lead (the contract's Markdown rule, `markdownProblem` on the server): the web
 * (`out`, opened in a new tab), an e-mail (`mail`), a page inside Clew (`inside`, never `//…` or `/\…`, which a browser
 * reads as another host, and never Clew's API, `/api…`, which is no page), or a part of this page (`part`,
 * `#<part id>`). Anything else is null and drawn as its text, whatever the page was given.
 */
export type MarkdownAddress =
  | { kind: 'out'; href: string }
  | { kind: 'mail'; href: string }
  | { kind: 'inside'; href: string }
  | { kind: 'part'; id: string };
export function markdownAddress(href: string | null | undefined): MarkdownAddress | null {
  const address = (href ?? '').trim();
  // White space, a backslash or a control character anywhere is refused, as the server refuses it.
  if (!address || /[\s\\\u0000-\u001f\u007f]/.test(address)) return null;
  if (/^https?:\/\/[^/?#\\]/i.test(address)) return { kind: 'out', href: address };
  if (/^mailto:\S+$/i.test(address)) return { kind: 'mail', href: address };
  if (/^\/(?![/\\])/.test(address) && !/^\/api(?:[/?#]|$)/i.test(address)) return { kind: 'inside', href: address };
  const part = /^#([\w-]+)$/.exec(address);
  return part ? { kind: 'part', id: part[1]! } : null;
}

/**
 * The level a heading in a page's text is drawn at (the contract's Markdown rule): `###`, the highest a text may hold,
 * is the block's own level (`floor`: the second before the page's first part, the third after one, so the page's
 * headings never skip a level), the rest follow under it, and a `#` or `##` that predates the rule is drawn at the
 * block's level too. Never above the sixth.
 */
export const markdownHeadingLevel = (depth: number, floor: 2 | 3): 2 | 3 | 4 | 5 | 6 =>
  Math.min(6, Math.max(floor, Math.round(depth) - 3 + floor)) as 2 | 3 | 4 | 5 | 6;

/** A node of Astryx's Markdown tree as the page's rule reads it: its kind, what it holds, and what the rule changes. */
export interface MarkdownNode {
  readonly type: string;
  readonly children?: readonly MarkdownNode[];
  readonly depth?: number;
  readonly checked?: boolean;
}
/** Whether a part of the tree holds any words: a link with none (its picture taken away) is not drawn. */
const hasWords = (node: MarkdownNode): boolean =>
  ('value' in node && typeof node.value === 'string' && node.value.trim() !== '') ||
  (node.children ?? []).some(hasWords);
/**
 * The contract's Markdown rule on the parsed text, as one transform of Astryx's tree, so Astryx still draws every part
 * with its own spacing: a picture is taken away, and a link left with no words with it; a heading is set to its level on
 * the page (`markdownHeadingLevel`), built anew without the place in the source that would pin it to the level written;
 * and a task-list item ("- [ ] …", which the server refuses since) is an ordinary item with no checkbox. A part the rule
 * does not change is returned as it was, the whole tree too when nothing changed. The links' addresses are judged where
 * they are drawn (`markdownAddress`), since only the page knows its parts.
 */
export function pageMarkdownRule<T extends MarkdownNode>(root: T, floor: 2 | 3): T {
  const visit = (node: MarkdownNode): MarkdownNode | null => {
    if (node.type === 'image') return null;
    let next = node;
    if (node.children) {
      const children = node.children.map(visit).filter((child): child is MarkdownNode => child !== null);
      if (children.length !== node.children.length || children.some((child, i) => child !== node.children![i]))
        next = { ...node, children };
    }
    if (next.type === 'link' && !hasWords(next)) return null;
    if (next.type === 'heading') {
      const depth = markdownHeadingLevel(next.depth ?? 3, floor);
      if (depth !== next.depth) next = { type: 'heading', depth, children: next.children ?? [] };
    }
    if (next.type === 'listItem' && 'checked' in next) {
      const { checked: _checked, ...item } = next;
      next = item;
    }
    return next;
  };
  return (visit(root) ?? root) as T;
}

/**
 * Where a checklist's ticks are kept in the reader's browser (D165 item 9: nothing about a person is kept in Clew): one
 * entry per guidance page, by the entrance's address name and the page's key (which outlives a change of its address),
 * holding the ids of the items ticked. An item's id is unique within its page.
 */
export const ticksKey = (entrance: string, page: string) => `clew:entrance-ticks:${entrance}:${page}`;

/** The browser storage a checklist reads and writes; any of its calls may throw (a private window, blocked storage). */
export type TickStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * The ids kept ticked for a page, every checklist of it together. Nothing kept, a storage that cannot be read and an
 * entry that is not a list of ids all read as nothing ticked.
 */
export function readTicks(storage: TickStorage | null, key: string): string[] {
  try {
    const text = storage?.getItem(key);
    const kept: unknown = text ? JSON.parse(text) : [];
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * A page's ticks once one checklist of it is changed: what the page's other checklists keep, and this one's `ticked`
 * among its own `items`.
 */
export function ticksAfter(kept: readonly string[], items: readonly string[], ticked: Iterable<string>): string[] {
  const mine = new Set(items);
  const next = new Set(kept.filter(id => !mine.has(id)));
  for (const id of ticked) if (mine.has(id)) next.add(id);
  return [...next].sort();
}

/**
 * The ticks kept for a page once it is read, with an item the page no longer has (removed since it was ticked) left out,
 * or null when nothing is to be forgotten.
 */
export function ticksStillOnPage(kept: readonly string[], onPage: Iterable<string>): string[] | null {
  const here = new Set(onPage);
  const still = kept.filter(id => here.has(id));
  return still.length === kept.length ? null : still;
}

/**
 * Keeps a page's ticks, or forgets them when none is left. A storage that refuses is let be: the ticks then last while
 * the page is open, which is what the page says nothing about.
 */
export function writeTicks(storage: TickStorage | null, key: string, ticks: readonly string[]): void {
  const ids = [...new Set(ticks)].sort();
  try {
    if (ids.length) storage?.setItem(key, JSON.stringify(ids));
    else storage?.removeItem(key);
  } catch {
    // Kept only while the page is open.
  }
}

/** The browser's storage, or null where reading it throws (blocked site data, a sandboxed frame). */
export function browserStorage(): TickStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

type Questions = BlockOf<'questions'>;
export type QuestionsOutcome = Questions['outcomes'][number];
/**
 * The outcome of questions with an outcome, by the contract's rule, as the reader's browser computes it (nothing is
 * sent anywhere). Until every question has an answer it is `incomplete`, with the questions that have none. `correct`
 * (a test): the number of right answers, and the outcome whose range holds it, if any. `points`: an answer that leads
 * to an outcome of its own decides it (the first in the questions' order), else the outcome whose range holds the sum
 * of the answers' points (an answer without points gives 0). An outcome with neither a least nor a greatest value is
 * reached only by an answer that names it; the first outcome in order whose range holds the value is the one.
 */
// The rule is the contract's (`ENTRANCE_QUESTIONS_RULES`), which the server holds a block to when it is saved.
export type QuestionsResult =
  | { kind: 'incomplete'; unanswered: string[] }
  | { kind: 'correct'; right: number; of: number; outcome: QuestionsOutcome | null }
  | { kind: 'points'; sum: number; outcome: QuestionsOutcome | null; decided: boolean };
export function questionsResult(
  block: Pick<Questions, 'scoring' | 'questions' | 'outcomes'>,
  chosen: Readonly<Record<string, string>>,
): QuestionsResult {
  const answers = block.questions.map(q => q.answers.find(a => a.id === chosen[q.id]));
  const unanswered = block.questions.filter((_, i) => !answers[i]).map(q => q.id);
  if (unanswered.length) return { kind: 'incomplete', unanswered };
  const picked = answers as NonNullable<(typeof answers)[number]>[];
  const ranged = (value: number) =>
    block.outcomes.find(
      o =>
        (o.min !== undefined || o.max !== undefined) &&
        (o.min === undefined || value >= o.min) &&
        (o.max === undefined || value <= o.max),
    ) ?? null;
  if (block.scoring === 'correct') {
    const right = picked.filter(a => a.correct === true).length;
    return { kind: 'correct', right, of: picked.length, outcome: ranged(right) };
  }
  for (const answer of picked) {
    const named = answer.outcome ? block.outcomes.find(o => o.id === answer.outcome) : undefined;
    if (named) return { kind: 'points', sum: total(picked), outcome: named, decided: true };
  }
  const sum = total(picked);
  return { kind: 'points', sum, outcome: ranged(sum), decided: false };
}
const total = (answers: ReadonlyArray<{ points?: number | undefined }>) =>
  answers.reduce((sum, a) => sum + (a.points ?? 0), 0);

/** The right answer of a question in a test, for what the page says under a wrong one. */
export const rightAnswer = (question: Questions['questions'][number]) => question.answers.find(a => a.correct === true);

/**
 * What the page says where the answers lead to nothing it has written (a page saved before the server refused such
 * questions): what the reader can do next, in the reader's own words.
 */
export const NO_OUTCOME = 'Sidan har inget besked för just de här svaren. Ändra ett svar eller börja om.';

/** What the page says once the result is shown, for a screen reader: the count or the outcome, in a sentence. */
export function resultWords(result: Exclude<QuestionsResult, { kind: 'incomplete' }>): string {
  const outcome = result.outcome ? result.outcome.title : null;
  if (result.kind === 'correct') {
    const count = `${result.right} av ${result.of} rätt`;
    return outcome ? `Resultat: ${count}. ${outcome}.` : `Resultat: ${count}.`;
  }
  return outcome ? `Resultat: ${outcome}.` : NO_OUTCOME;
}

/** A read-only field of text to copy is as tall as its text, within reason: two lines at least, eight at most. */
export function copyRows(text: string, perLine = 70): number {
  const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return Math.min(8, Math.max(2, lines));
}
