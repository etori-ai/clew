import type { ConnectorAudience, ManifestBreak, ManifestLoss } from '@clew/contracts';
import {
  ENTRANCE_BLOCKS_NOT_YET,
  ENTRANCE_MARKDOWN_BRACKETS_MAX,
  ENTRANCE_MARKDOWN_DEPTH_MAX,
  ENTRANCE_MARKDOWN_EMPHASES_MAX,
  ENTRANCE_MARKDOWN_PARSED_LINES_MAX,
  ENTRANCE_MARKDOWN_PARSED_MAX,
  ENTRANCE_MARKDOWN_UNDERLINES_MAX,
  ENTRANCE_MARKDOWN_UNPARSED_DEPTH_MAX,
  ENTRANCE_DOCUMENT_MAX,
  ENTRANCE_ITEMS_MAX,
  ENTRANCE_ITEM_KINDS,
  ENTRANCE_PAGE_REFERENCES_MAX,
  ENTRANCE_VIEW_FIGURES_MAX,
  ENTRANCE_VIEW_NAME_MAX,
  entranceItemRef,
  type EntranceBlockKind,
  type EntranceContactPerson,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceItemKind,
  type EntranceItemTarget,
  type EntrancePage,
  type EntrancePageEntry,
  type EntrancePageReading,
  type EntranceReadAssistant,
  type EntranceReadBlock,
  type EntranceReadTool,
  type EntranceReadItem,
  type EntranceReadPageCard,
  type EntranceReading,
  type EntranceView,
} from '@clew/contracts/entrances';
import type {
  CatalogueAction,
  CatalogueAssistant,
  CatalogueFigure,
  CatalogueSilentSource,
  CatalogueSilentTool,
  CatalogueTool,
  CatalogueView,
  EntranceRecord,
  MarkdownNode,
  ReachTarget,
} from './ports';

/**
 * The entrances module's pure rules (D178): what a document must be, how it is resolved for one reader against what
 * the catalogue answers for them, which view opens first, and what an audit row says of a change. No I/O, no clock.
 */

/** An item where it stands: the view and section it is in and its place among the section's items. */
export interface PlacedItem {
  view: string;
  section: string;
  order: number;
  item: EntranceItem;
}
/**
 * What the catalogue answered for one person, as the resolution reads it. Assistants and tools only where they were
 * asked: the assistants the sources list for them, and of the tools placed those whose declaration the source answered
 * for them (D179 item 2).
 */
export interface CatalogueAnswer {
  views: readonly CatalogueView[];
  figures: readonly CatalogueFigure[];
  actions: readonly CatalogueAction[];
  assistants?: readonly CatalogueAssistant[];
  tools?: readonly CatalogueTool[];
  /**
   * What did not answer when the sources were asked: whole systems for their assistants, and placed tools one by one.
   * Only an editor's check reads it; a reader's page draws nothing of a thing whose source is silent.
   */
  silent?: { sources: readonly CatalogueSilentSource[]; tools: readonly CatalogueSilentTool[] };
}

const trimmed = (value: string | undefined) => {
  const text = value?.trim();
  return text ? text : undefined;
};
const withLine = (value: string | undefined) => {
  const line = trimmed(value);
  return line ? { line } : {};
};
function normalizeItem(item: EntranceItem): EntranceItem {
  switch (item.kind) {
    case 'view':
      return { kind: 'view', key: item.key, capability: item.capability, ...withLine(item.line) };
    case 'figure':
      return { kind: 'figure', key: item.key, connector: item.connector, area: item.area, ...withLine(item.line) };
    case 'assistant':
      return { kind: 'assistant', key: item.key, id: item.id, ...withLine(item.line) };
    case 'action':
      return { kind: 'action', key: item.key, capability: item.capability, ...withLine(item.line) };
    case 'link':
      return {
        kind: 'link',
        key: item.key,
        address: item.address.trim(),
        name: item.name.trim(),
        ...withLine(item.line),
      };
    case 'page':
      return { kind: 'page', key: item.key, page: item.page, ...withLine(item.line) };
    case 'tool':
      return { kind: 'tool', key: item.key, id: item.id, ...withLine(item.line) };
  }
}
/** An optional text as it is kept: trimmed, and left out when nothing is left. */
const optional = <K extends string>(name: K, value: string | undefined) => {
  const text = trimmed(value);
  return (text ? { [name]: text } : {}) as Partial<Record<K, string>>;
};
type PageCardItem = Extract<EntranceItem, { kind: 'view' | 'action' | 'link' | 'page' }>;
function normalizeEntry(entry: EntrancePageEntry): EntrancePageEntry {
  switch (entry.kind) {
    case 'part':
      return { kind: 'part', id: entry.id, heading: entry.heading.trim(), short: entry.short.trim() };
    case 'text':
      return { kind: 'text', id: entry.id, text: entry.text.trim() };
    case 'notice':
      return {
        kind: 'notice',
        id: entry.id,
        tone: entry.tone,
        title: entry.title.trim(),
        ...optional('text', entry.text),
      };
    case 'cards':
      return {
        kind: 'cards',
        id: entry.id,
        ...(entry.layout ? { layout: entry.layout } : {}),
        cards: entry.cards.map(card =>
          'item' in card
            ? { id: card.id, item: normalizeItem(card.item) as PageCardItem }
            : {
                id: card.id,
                title: card.title.trim(),
                ...optional('text', card.text),
                ...optional('figure', card.figure),
              },
        ),
      };
    case 'comparison':
      return {
        kind: 'comparison',
        id: entry.id,
        columns: entry.columns.map(column => ({
          title: column.title.trim(),
          ...(column.mark ? { mark: column.mark } : {}),
          text: column.text.trim(),
        })),
      };
    case 'checklist':
      return {
        kind: 'checklist',
        id: entry.id,
        groups: entry.groups.map(group => ({
          id: group.id,
          title: group.title.trim(),
          items: group.items.map(item => ({
            id: item.id,
            label: item.label.trim(),
            ...optional('description', item.description),
          })),
        })),
      };
    case 'chooser':
      return {
        kind: 'chooser',
        id: entry.id,
        question: entry.question.trim(),
        ...(entry.as ? { as: entry.as } : {}),
        options: entry.options.map(option => ({
          id: option.id,
          label: option.label.trim(),
          ...optional('title', option.title),
          text: option.text.trim(),
        })),
      };
    case 'questions':
      return {
        kind: 'questions',
        id: entry.id,
        ...optional('title', entry.title),
        scoring: entry.scoring,
        questions: entry.questions.map(question => ({
          id: question.id,
          text: question.text.trim(),
          answers: question.answers.map(answer => ({
            id: answer.id,
            label: answer.label.trim(),
            ...(answer.correct ? { correct: true } : {}),
            ...(answer.points !== undefined ? { points: answer.points } : {}),
            ...(answer.outcome ? { outcome: answer.outcome } : {}),
            ...optional('explanation', answer.explanation),
          })),
        })),
        outcomes: entry.outcomes.map(outcome => ({
          id: outcome.id,
          title: outcome.title.trim(),
          ...optional('text', outcome.text),
          ...(outcome.min !== undefined ? { min: outcome.min } : {}),
          ...(outcome.max !== undefined ? { max: outcome.max } : {}),
        })),
      };
    case 'copy':
      return { kind: 'copy', id: entry.id, ...optional('title', entry.title), text: entry.text.trim() };
    case 'files':
      return {
        kind: 'files',
        id: entry.id,
        files: entry.files.map(file => ({
          id: file.id,
          name: file.name.trim(),
          ...optional('description', file.description),
          file: file.file,
        })),
      };
    case 'contact':
      return {
        kind: 'contact',
        id: entry.id,
        role: entry.role.kind === 'position' ? { kind: 'position', code: entry.role.code.trim() } : entry.role,
        ...optional('line', entry.line),
      };
    case 'assistant':
      return { kind: 'assistant', id: entry.id, assistant: entry.assistant, ...optional('line', entry.line) };
  }
}
const normalizePage = (page: EntrancePage): EntrancePage => ({
  key: page.key,
  slug: page.slug,
  title: page.title.trim(),
  ...withLine(page.line),
  blocks: page.blocks.map(normalizeEntry),
});
/** The document as it is kept: every text trimmed, and an optional line left empty not kept. */
export function normalizeDocument(document: EntranceDocument): EntranceDocument {
  return {
    name: document.name.trim(),
    ...withLine(document.line),
    audience: document.audience,
    views: document.views.map(view => ({
      key: view.key,
      name: view.name.trim(),
      opensFirstFor: view.opensFirstFor,
      sections: view.sections.map(section => ({
        key: section.key,
        heading: section.heading.trim(),
        ...withLine(section.line),
        items: section.items.map(normalizeItem),
      })),
    })),
    // A document with no page keeps no list of pages, so it is kept as it was before pages were.
    ...(document.pages?.length ? { pages: document.pages.map(normalizePage) } : {}),
  };
}
/** Every item of the document's views where it stands, view by view and section by section, in order. */
export const placedItems = (document: Pick<EntranceDocument, 'views'>): PlacedItem[] =>
  document.views.flatMap(view =>
    view.sections.flatMap(section =>
      section.items.map((item, order) => ({ view: view.key, section: section.key, order, item })),
    ),
  );
/** A card of a page that leads somewhere, where it stands: the page, the block and its place among the block's cards. */
export interface PageCardPlacement {
  page: string;
  block: string;
  order: number;
  item: PageCardItem;
}
/** Every card of the document's pages that leads somewhere, page by page and block by block, in order. */
export const pageCardItems = (document: EntranceDocument): PageCardPlacement[] =>
  (document.pages ?? []).flatMap(page =>
    page.blocks.flatMap(entry =>
      entry.kind === 'cards'
        ? entry.cards.flatMap((card, order) =>
            'item' in card ? [{ page: page.key, block: entry.id, order, item: card.item }] : [],
          )
        : [],
    ),
  );
/**
 * Every placement of an item in the document, wherever it stands: in a view's section, or as a card of a page that
 * leads somewhere. `at` says where, `order` its place there. What is checked placement by placement (what an editor may
 * place, what an audit row names, what a connector's change breaks) is asked of these.
 */
export interface Placement {
  at: string;
  order: number;
  item: EntranceItem;
}
export const placements = (document: EntranceDocument): Placement[] => [
  ...placedItems(document).map(p => ({ at: `view:${p.view}/${p.section}`, order: p.order, item: p.item })),
  ...pageCardItems(document).map(p => ({ at: `page:${p.page}/${p.block}`, order: p.order, item: p.item })),
];
/**
 * Why a normalised document cannot be kept as a draft, in Swedish for the editor, or undefined when it can. The
 * contract bounds its shape; this holds what the contract cannot say, the Markdown rule among it, with what the
 * document's texts may cost to parse together bounded (`parsedWithin`).
 */
export function documentProblem(document: EntranceDocument, parse: MarkdownParse): string | undefined {
  try {
    return documentRules(document, parsedWithin(parse));
  } catch (error) {
    if (error instanceof ParsedTooMuch) return PARSED_PROBLEM;
    throw error;
  }
}
/** A number as Swedish writes it, its thousands set apart by a space that does not break: 150 000. */
const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
const PARSED_PROBLEM = `Texter med länkar, rubriker, betoningar eller annan formatering får i en ingång ha högst ${grouped(ENTRANCE_MARKDOWN_PARSED_MAX)} tecken och ${grouped(ENTRANCE_MARKDOWN_PARSED_LINES_MAX)} rader tillsammans, där varje | i en tabell räknas som en rad till. Korta dem, eller dela upp innehållet på fler ingångar.`;
/** One document's texts have been parsed past `ENTRANCE_MARKDOWN_PARSED_MAX` or `ENTRANCE_MARKDOWN_PARSED_LINES_MAX`. */
class ParsedTooMuch extends Error {}
/**
 * The parse for one document's check, counting what it is given: past the most characters or lines one document's
 * parsed texts may hold together (`ENTRANCE_MARKDOWN_PARSED_RULE`), it stops the check before parsing more. A `|` counts
 * as a line, since a table's cell costs the parser about what a line does.
 */
function parsedWithin(parse: MarkdownParse): MarkdownParse {
  let characters = 0;
  let lines = 0;
  return markdown => {
    characters += markdown.length;
    lines += 1;
    for (let i = 0; i < markdown.length; i++) if (markdown[i] === '\n' || markdown[i] === '|') lines += 1;
    if (characters > ENTRANCE_MARKDOWN_PARSED_MAX || lines > ENTRANCE_MARKDOWN_PARSED_LINES_MAX)
      throw new ParsedTooMuch();
    return parse(markdown);
  };
}
function documentRules(document: EntranceDocument, parse: MarkdownParse): string | undefined {
  if (!document.name) return 'Ge ingången ett namn.';
  const keys = new Set<string>();
  const taken = (key: string) => keys.size === keys.add(key).size;
  let items = 0;
  for (const view of document.views) {
    if (!view.name) return 'Ge varje vy ett namn.';
    if (taken(view.key)) return 'Två delar av ingången har samma nyckel.';
    let figures = 0;
    for (const section of view.sections) {
      if (!section.heading) return 'Ge varje avsnitt en rubrik.';
      if (taken(section.key)) return 'Två delar av ingången har samma nyckel.';
      for (const item of section.items) {
        if (item.kind === 'link' && !item.name) return 'Ge varje länk ett namn.';
        if (taken(item.key)) return 'Två delar av ingången har samma nyckel.';
        if (item.kind === 'figure') figures++;
        items++;
      }
    }
    if (figures > ENTRANCE_VIEW_FIGURES_MAX) return `En vy kan visa högst ${ENTRANCE_VIEW_FIGURES_MAX} siffror.`;
  }
  if (items > ENTRANCE_ITEMS_MAX) return `En ingång rymmer högst ${ENTRANCE_ITEMS_MAX} kort.`;
  const problem = pagesProblem(document, taken, parse);
  if (problem) return problem;
  if (JSON.stringify(document).length > ENTRANCE_DOCUMENT_MAX)
    return 'Ingången är för stor för att sparas. Korta texterna eller dela upp innehållet på färre sidor.';
  return undefined;
}
const SAME_KEY = 'Två delar av ingången har samma nyckel.';
const SAME_ID = 'Två delar av en sida har samma nyckel.';
/** Why a kind of block cannot be used yet (D178, "Not established"), in Swedish for the editor. */
export const NOT_YET: Readonly<Partial<Record<EntranceBlockKind, string>>> = {
  files: 'Filer kan inte läggas på en sida ännu: var filer och bilder ska sparas är inte bestämt.',
  assistant:
    'En assistent kan inte läggas på en sida ännu: om en sidas text får ges till en assistent är inte bestämt.',
};
/**
 * Why the document's guidance pages cannot be kept, or undefined when they can: every page's key unique in the document
 * and its address among the pages, each part, block and everything inside it holding what it must and an id unique in
 * its page, no kind of block not usable yet, every text keeping the Markdown rule, every `page` item, in a view or on a
 * card, naming a page the document holds, and no more cards leading somewhere than `ENTRANCE_PAGE_REFERENCES_MAX`.
 */
function pagesProblem(
  document: EntranceDocument,
  taken: (key: string) => boolean,
  parse: MarkdownParse,
): string | undefined {
  const pages = document.pages ?? [];
  const slugs = new Set<string>();
  let references = 0;
  for (const page of pages) {
    if (taken(page.key)) return SAME_KEY;
    if (slugs.size === slugs.add(page.slug).size) return 'Två sidor i ingången har samma adress.';
    if (!page.title) return 'Ge varje sida en rubrik.';
    const ids = new Set<string>();
    const own = (id: string) => ids.size === ids.add(id).size;
    for (const entry of page.blocks) {
      if (own(entry.id)) return SAME_ID;
      const problem = entryProblem(entry, own, taken, parse);
      if (problem) return problem;
      if (entry.kind === 'cards') references += entry.cards.filter(card => 'item' in card).length;
    }
  }
  if (references > ENTRANCE_PAGE_REFERENCES_MAX)
    return `Sidorna kan ha högst ${ENTRANCE_PAGE_REFERENCES_MAX} kort som leder vidare.`;
  const keys = new Set(pages.map(page => page.key));
  for (const { item } of placements(document))
    if (item.kind === 'page' && !keys.has(item.page)) return 'Ett kort leder till en sida som inte finns i ingången.';
  return undefined;
}
/** Why one entry of a page cannot be kept, or undefined. `own` claims an id in the page, `taken` a key in the document. */
function entryProblem(
  entry: EntrancePageEntry,
  own: (id: string) => boolean,
  taken: (key: string) => boolean,
  parse: MarkdownParse,
): string | undefined {
  if (entry.kind !== 'part' && ENTRANCE_BLOCKS_NOT_YET.includes(entry.kind)) return NOT_YET[entry.kind];
  const text = (value: string | undefined) => (value ? markdownProblem(value, parse) : undefined);
  switch (entry.kind) {
    case 'part':
      return entry.heading && entry.short ? undefined : 'Ge varje del av en sida en rubrik och ett kort namn.';
    case 'text':
      return entry.text ? markdownProblem(entry.text, parse) : 'En text på en sida är tom.';
    case 'notice':
      return entry.title ? text(entry.text) : 'Ge varje notis en rubrik.';
    case 'cards':
      for (const card of entry.cards) {
        if (own(card.id)) return SAME_ID;
        if ('item' in card) {
          if (taken(card.item.key)) return SAME_KEY;
          if (card.item.kind === 'link' && !card.item.name) return 'Ge varje länk ett namn.';
        } else {
          if (!card.title) return 'Ge varje kort en rubrik.';
          const problem = text(card.text);
          if (problem) return problem;
        }
      }
      return undefined;
    case 'comparison':
      for (const column of entry.columns) {
        if (!column.title || !column.text) return 'Ge båda kolumnerna en rubrik och en text.';
        const problem = markdownProblem(column.text, parse);
        if (problem) return problem;
      }
      return undefined;
    case 'checklist':
      for (const group of entry.groups) {
        if (own(group.id)) return SAME_ID;
        if (!group.title) return 'Ge varje grupp i en checklista en rubrik.';
        for (const item of group.items) {
          if (own(item.id)) return SAME_ID;
          if (!item.label) return 'Skriv varje punkt i en checklista.';
        }
      }
      return undefined;
    case 'chooser':
      if (!entry.question) return 'Skriv vad läsaren väljer.';
      for (const option of entry.options) {
        if (own(option.id)) return SAME_ID;
        if (!option.label || !option.text) return 'Ge varje val ett namn och en text.';
        const problem = markdownProblem(option.text, parse);
        if (problem) return problem;
      }
      return undefined;
    case 'questions':
      return questionsProblem(entry, own, text);
    case 'copy':
      return entry.text ? undefined : 'En text att kopiera är tom.';
    case 'contact':
      return entry.role.kind === 'position' && !entry.role.code ? 'Välj en befattning.' : undefined;
    case 'files':
    case 'assistant':
      return NOT_YET[entry.kind];
  }
}
function questionsProblem(
  entry: Extract<EntrancePageEntry, { kind: 'questions' }>,
  own: (id: string) => boolean,
  text: (value: string | undefined) => string | undefined,
): string | undefined {
  const outcomes = new Set<string>();
  for (const outcome of entry.outcomes) {
    if (own(outcome.id)) return SAME_ID;
    if (!outcome.title) return 'Ge varje utfall en rubrik.';
    if (outcome.min !== undefined && outcome.max !== undefined && outcome.min > outcome.max)
      return 'Ett utfall gäller från ett värde som är högre än det det gäller till.';
    const problem = text(outcome.text);
    if (problem) return problem;
    outcomes.add(outcome.id);
  }
  if (entry.scoring === 'points' && !outcomes.size) return 'Frågor med poäng behöver minst ett utfall.';
  for (const question of entry.questions) {
    if (own(question.id)) return SAME_ID;
    if (!question.text) return 'Skriv varje fråga.';
    for (const answer of question.answers) {
      if (own(answer.id)) return SAME_ID;
      if (!answer.label) return 'Skriv varje svar.';
      if (entry.scoring === 'correct' && (answer.points !== undefined || answer.outcome))
        return 'Ett test har rätta svar, inte poäng eller egna utfall.';
      if (entry.scoring === 'points' && answer.correct) return 'Frågor med poäng har inga rätta svar.';
      if (answer.outcome && !outcomes.has(answer.outcome)) return 'Ett svar leder till ett utfall som inte finns.';
      const problem = text(answer.explanation);
      if (problem) return problem;
    }
    if (entry.scoring === 'correct' && question.answers.filter(answer => answer.correct).length !== 1)
      return 'Varje fråga i ett test har ett enda rätt svar.';
  }
  return outcomesProblem(entry);
}
/** Two ranges share a value; a side left out reaches as far as there are values. */
const overlaps = (a: { min?: number; max?: number }, b: { min?: number; max?: number }) =>
  (a.min ?? -Infinity) <= (b.max ?? Infinity) && (b.min ?? -Infinity) <= (a.max ?? Infinity);
const holds = (outcome: { min?: number; max?: number }, value: number) =>
  (outcome.min ?? -Infinity) <= value && value <= (outcome.max ?? Infinity);
/**
 * The results the answers can give when no answer chosen leads to an outcome of its own (`ENTRANCE_QUESTIONS_RULES`):
 * for a test every number right from 0 to the number of questions, for points every sum of one answer a question among
 * the answers that lead to none. Empty when some question has only such answers, since a chosen one always decides.
 * At most a few thousand sums, since a question has at most eight answers of at most a hundred points.
 */
export function reachableResults(entry: Extract<EntrancePageEntry, { kind: 'questions' }>): number[] {
  if (entry.scoring === 'correct') return Array.from({ length: entry.questions.length + 1 }, (_, n) => n);
  let sums = new Set([0]);
  for (const question of entry.questions) {
    const points = [...new Set(question.answers.filter(a => !a.outcome).map(a => a.points ?? 0))];
    if (!points.length) return [];
    const next = new Set<number>();
    for (const sum of sums) for (const p of points) next.add(sum + p);
    sums = next;
  }
  return [...sums].sort((a, b) => a - b);
}
/**
 * Why the outcomes of questions do not give every reader one outcome (`ENTRANCE_QUESTIONS_RULES`): no two ranges share
 * a result; every outcome is reached, by a range some result falls in or, with points, by an answer that leads to it;
 * and with points every result the answers can give, when no answer chosen leads to an outcome, falls in a range, so the
 * page never says that nothing applies. A test may have no outcome, and its outcomes need not cover every number right:
 * its page says the number right whatever happens.
 */
function outcomesProblem(entry: Extract<EntrancePageEntry, { kind: 'questions' }>): string | undefined {
  const ranged = entry.outcomes.filter(o => o.min !== undefined || o.max !== undefined);
  for (let i = 0; i < ranged.length; i++)
    for (let j = i + 1; j < ranged.length; j++)
      if (overlaps(ranged[i]!, ranged[j]!))
        return 'Två utfall gäller för samma resultat. Låt varje resultat höra till ett utfall.';
  const results = reachableResults(entry);
  const named = new Set(entry.questions.flatMap(q => q.answers.flatMap(a => (a.outcome ? [a.outcome] : []))));
  for (const outcome of entry.outcomes) {
    const isRanged = outcome.min !== undefined || outcome.max !== undefined;
    if (!isRanged && !named.has(outcome.id))
      return entry.scoring === 'correct'
        ? 'Ett utfall i ett test nås aldrig: ge det ett lägsta eller högsta antal rätt.'
        : 'Ett utfall nås aldrig: ge det ett lägsta eller högsta värde, eller låt ett svar leda till det.';
    if (isRanged && !named.has(outcome.id) && !results.some(value => holds(outcome, value)))
      return 'Ett utfall gäller bara för resultat som svaren aldrig kan ge.';
  }
  if (entry.scoring === 'points') {
    const uncovered = results.find(value => !ranged.some(o => holds(o, value)));
    if (uncovered !== undefined)
      return `Svaren kan ge ${uncovered} poäng, och inget utfall gäller för det. Låt utfallen täcka varje summa, eller låt ett svar leda till ett utfall.`;
  }
  return undefined;
}
/** A text parsed as CommonMark with GitHub's extensions, to the tree the page draws: the module's text port. */
export type MarkdownParse = (markdown: string) => MarkdownNode;
const HTML_PROBLEM = 'En text får inte innehålla HTML.';
const PICTURE_PROBLEM = 'En text får inte innehålla bilder.';
const LINK_PROBLEM =
  'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, till en sida i Clew eller till en del av sidan.';
const HEADING_PROBLEM = 'Rubriker på första och andra nivån görs med en ny del på sidan, inte i en text.';
const TASK_PROBLEM = 'En lista med rutor att kryssa i görs med en checklista, inte i en text.';
const DEPTH_PROBLEM = `En text får inte vara nästlad i fler än ${ENTRANCE_MARKDOWN_DEPTH_MAX} nivåer, med citat, listor eller betoningar i varandra.`;
/**
 * Whether an address may be a link's (`ENTRANCE_MARKDOWN_RULE`), as the parser decoded it: https: or http: with a host,
 * mailto:, a path inside Clew that starts with a single slash and is not under `/api/`, written plainly or
 * percent-encoded, or a part of the same page. Never with a backslash, white space or a control character, wherever it
 * stands: a browser reads `/\\evil` as another host, and a tab inside an address is dropped.
 */
export function allowedAddress(url: string): boolean {
  if (/[\s\p{Cc}\\]/u.test(url)) return false;
  if (/^https?:\/\/[^/?#]/i.test(url) || /^mailto:./i.test(url) || /^#[\w-]+$/.test(url)) return true;
  if (!url.startsWith('/') || url.startsWith('//')) return false;
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    return false;
  }
  return ![url, decoded].some(path => /^\/api(?:[/?#]|$)/i.test(path) || path.startsWith('//'));
}
const BRACKETS_PROBLEM = `En text får ha högst ${ENTRANCE_MARKDOWN_BRACKETS_MAX} länkar, och högst ${ENTRANCE_MARKDOWN_BRACKETS_MAX} av vart och ett av tecknen [ och ].`;
const EMPHASES_PROBLEM = `En text får ha högst ${ENTRANCE_MARKDOWN_EMPHASES_MAX} betoningar och genomstrykningar, räknat som följder av tecknen *, _ och ~.`;
const UNDERLINES_PROBLEM = `En text får ha högst ${ENTRANCE_MARKDOWN_UNDERLINES_MAX} rader med bara likhetstecken eller bara bindestreck.`;
/** What a text's characters say of the parser's work, counted in one pass before anything is parsed. */
interface MarkdownMarks {
  opening: number;
  closing: number;
  emphases: number;
  underlines: number;
  /** The most containers any line can stand in, never fewer than it does (`lineDepth`). */
  depth: number;
}
const isSpace = (char: string | undefined) =>
  char === undefined || char === ' ' || char === '\t' || char === '\n' || char === '\r';
/**
 * How many quotations and list items a line can stand in, at least as many as it does: a `>` or a list's marker in the
 * line's opening counts one each, and so do every two columns of indentation there (a tab four columns), since a list
 * item is continued only by indenting under its content, two columns at the least. A lazy line opens nothing.
 */
function lineDepth(line: string): number {
  let depth = 0;
  let columns = 0;
  for (let i = 0; i < line.length;) {
    const char = line[i]!;
    if (char === ' ') columns += 1;
    else if (char === '\t') columns += 4;
    else if (char === '>') depth += 1;
    else {
      const marker = /^(?:[*+-]|\d{1,9}[.)])(?=[ \t]|$)/.exec(line.slice(i, i + 11));
      if (!marker) break;
      depth += 1;
      i += marker[0].length;
      continue;
    }
    i += 1;
  }
  return depth + Math.floor(columns / 2);
}
function markdownMarks(markdown: string): MarkdownMarks {
  const marks: MarkdownMarks = { opening: 0, closing: 0, emphases: 0, underlines: 0, depth: 0 };
  for (let i = 0; i < markdown.length;) {
    const char = markdown[i]!;
    if (char === '[') marks.opening += 1;
    else if (char === ']') marks.closing += 1;
    else if (char === '*' || char === '_' || char === '~') {
      let end = i + 1;
      while (markdown[end] === char) end += 1;
      // A run that can open or close emphasis touches a character other than white space on one side at least.
      if (!isSpace(markdown[i - 1]) || !isSpace(markdown[end])) marks.emphases += 1;
      i = end;
      continue;
    }
    i += 1;
  }
  for (const line of markdown.split('\n')) {
    if (/^[ \t>]*(?:=+|-+)[ \t\r]*$/.test(line)) marks.underlines += 1;
    marks.depth = Math.max(marks.depth, lineDepth(line));
  }
  return marks;
}
/**
 * Why a text costs more to parse than the rule allows (`ENTRANCE_MARKDOWN_RULE`), read from its characters before it
 * is parsed. The parser's work grows with each of these counts times the text's length, as a review of 2026-12-02
 * measured: a link or a picture is resolved by rewriting the list of everything parsed before it, and so is a pair of
 * emphasis or strikethrough marks and a heading underlined with `=` or `-`; a line nested in containers is checked
 * against every one it stands in. A line that can stand in more than twice the depth a tree may have is refused here
 * as nested too deep; within that, the tree's own depth is judged once it is parsed.
 */
function costProblem(marks: MarkdownMarks): string | undefined {
  if (marks.depth > 2 * ENTRANCE_MARKDOWN_DEPTH_MAX) return DEPTH_PROBLEM;
  if (marks.opening > ENTRANCE_MARKDOWN_BRACKETS_MAX || marks.closing > ENTRANCE_MARKDOWN_BRACKETS_MAX)
    return BRACKETS_PROBLEM;
  if (marks.emphases > ENTRANCE_MARKDOWN_EMPHASES_MAX) return EMPHASES_PROBLEM;
  if (marks.underlines > ENTRANCE_MARKDOWN_UNDERLINES_MAX) return UNDERLINES_PROBLEM;
  return undefined;
}
/**
 * Whether a text could hold anything the rule refuses, read by its characters alone, so that most texts are not parsed:
 * raw HTML and an autolink need `<`; a link, a picture, a definition and a task need `[`; a heading of the first two
 * levels needs `#` or a line of `=` or `-` under text (inside a quotation or a list as well); a backslash or a control
 * character may hide an address; GitHub's autolinks without brackets make links of `www.`, `http`, an e-mail address
 * and `xmpp:` alone, of which only `xmpp:` is refused; and a tree deeper than the rule allows needs emphasis or
 * strikethrough (`*`, `_`, `~`) or lines nested deeper than `ENTRANCE_MARKDOWN_UNPARSED_DEPTH_MAX`. Never false where the tree has a
 * problem, which `tests/unit/entrance-markdown.test.ts` holds it to.
 */
function mayBreakTheRule(markdown: string, marks: MarkdownMarks): boolean {
  if (marks.depth > ENTRANCE_MARKDOWN_UNPARSED_DEPTH_MAX) return true;
  if (/[<[#\\*_~\p{Cc}]|xmpp:/iu.test(markdown.replace(/[\n\t]/g, ' '))) return true;
  return markdown.split('\n').some(line => /[=-]/.test(line) && /^[\s>*+\d.)=-]*$/.test(line));
}
/**
 * Why a text breaks the Markdown rule (`ENTRANCE_MARKDOWN_RULE`), in Swedish for the editor, or undefined: what the
 * text would cost to parse is bounded first (`costProblem`), and then the tree the text parses to is walked, so a thing
 * is judged however it was written (by reference, in a quotation or a list, with escapes or character references). Raw
 * HTML, a picture, a task list, a heading of the first two levels, a tree nested too deep, and a link, autolink or
 * definition whose address is not allowed are refused.
 */
export function markdownProblem(markdown: string, parse: MarkdownParse): string | undefined {
  const marks = markdownMarks(markdown);
  const costly = costProblem(marks);
  if (costly) return costly;
  if (!mayBreakTheRule(markdown, marks)) return undefined;
  let tree: MarkdownNode;
  try {
    tree = parse(markdown);
  } catch (error) {
    // Should a text within the bounds still run the parser out of stack, it is refused as nested too deep, which is
    // what runs a parser out of stack. Anything else is a failure of the parser and is the server's.
    if (error instanceof RangeError) return DEPTH_PROBLEM;
    throw error;
  }
  return treeProblem(tree);
}
/** The first problem the rule finds in a parsed tree, walked without recursion so a deep nesting cannot exhaust it. */
export function treeProblem(root: MarkdownNode): string | undefined {
  const stack: Array<[MarkdownNode, number]> = [[root, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (depth > ENTRANCE_MARKDOWN_DEPTH_MAX) return DEPTH_PROBLEM;
    switch (node.type) {
      case 'html':
        return HTML_PROBLEM;
      case 'image':
      case 'imageReference':
        return PICTURE_PROBLEM;
      case 'heading':
        if ((node.depth ?? 6) <= 2) return HEADING_PROBLEM;
        break;
      case 'link':
      case 'definition':
        if (!allowedAddress(node.url ?? '')) return LINK_PROBLEM;
        break;
      case 'listItem':
        if (typeof node.checked === 'boolean') return TASK_PROBLEM;
        break;
    }
    if (node.children) for (let i = node.children.length - 1; i >= 0; i--) stack.push([node.children[i]!, depth + 1]);
  }
  return undefined;
}
/** Why a draft cannot be published, or undefined when it can: a reader's page needs a view to open. */
export const publishProblem = (document: EntranceDocument): string | undefined =>
  document.views.length ? undefined : 'Ingången behöver minst en vy för att kunna publiceras.';
/**
 * The view that opens first for a reader (D178 item 5): of the views whose audience names people, the first in order
 * the reader is in; otherwise the first view for everyone; otherwise the first view. A view for a group is therefore
 * found before a view for everyone, wherever the editor put it.
 */
export function opensFirst(
  views: readonly EntranceView[],
  inAudience: (audience: ConnectorAudience) => boolean,
): string | undefined {
  const named = views.find(view => view.opensFirstFor.mode !== 'all' && inAudience(view.opensFirstFor));
  return (named ?? views.find(view => view.opensFirstFor.mode === 'all') ?? views[0])?.key;
}
const lookups = (answer: CatalogueAnswer) => ({
  views: new Map(answer.views.map(v => [v.capability, v])),
  figures: new Map(answer.figures.map(f => [`${f.connector}/${f.area}`, f])),
  actions: new Map(answer.actions.map(a => [a.capability, a])),
  assistants: new Map((answer.assistants ?? []).map(a => [a.id, a])),
  tools: new Map((answer.tools ?? []).map(t => [t.id, t])),
});
/** Clew's page a view opens at: the read's own page where it has one, else its page under `/tools`. */
export const viewPath = (view: Pick<CatalogueView, 'capability' | 'page'>) =>
  view.page ?? `/tools/${encodeURIComponent(view.capability)}`;
/**
 * The published document resolved for one reader (the system design, section 6): every item against what the catalogue
 * answered for them, dropped when it resolves to nothing, for whatever reason. Assistants and tools are left for their
 * own reads. A section with nothing left is left out unless it holds an assistant or a tool, which may still arrive.
 */
export function resolveReading(
  slug: string,
  document: EntranceDocument,
  answer: CatalogueAnswer,
  inAudience: (audience: ConnectorAudience) => boolean,
  reader: Pick<EntranceReading, 'keeps' | 'starred'>,
): EntranceReading {
  const resolve = resolver(slug, document, answer);
  return {
    slug,
    name: document.name,
    ...(document.line ? { line: document.line } : {}),
    keeps: reader.keeps,
    starred: [...reader.starred],
    opensFirst: opensFirst(document.views, inAudience)!,
    views: document.views.map(view => ({
      key: view.key,
      name: view.name,
      sections: view.sections.flatMap(section => {
        const items = section.items.flatMap((item, order) => {
          const resolved = resolve(item, order);
          return resolved ? [resolved] : [];
        });
        return items.length || section.items.some(item => item.kind === 'assistant' || item.kind === 'tool')
          ? [{ key: section.key, heading: section.heading, ...(section.line ? { line: section.line } : {}), items }]
          : [];
      }),
    })),
  };
}
/** A guidance page's address in Clew: under its entrance (D178 item 8). */
export const pagePath = (entrance: string, page: string) => `/entrances/${entrance}/${page}`;
/**
 * What a reader has open in an entrance, told beyond its page by name only: to the assistant beside the page (the
 * system design for entrances, section 8). The page's name, the part of it shown (a view's name), what it is a page of
 * (a guidance page's entrance), what it shows the reader in its order, and whether it holds text of its own that is not
 * told (`withheld`).
 */
export interface EntranceShown {
  name: string;
  part?: string;
  within?: string;
  things: Array<{
    kind: 'view' | 'figure' | 'action' | 'tool' | 'assistant' | 'link' | 'page';
    name: string;
    source?: string;
    /** The connector a thing of a connected system lives in, so whoever tells it on can ask whether they may. */
    connector?: string;
    capability?: string;
    /** A tool's key in its source, by which the assistant may prepare its start for the reader (D176 item 3). */
    ref?: string;
    address?: string;
    /** What a tool is for, as its author wrote it in its source. */
    description?: string;
  }>;
  withheld?: true;
}
/**
 * An entrance at one view as it is told beyond its page (`EntranceShown`), from the reading resolved for the reader, so
 * every item in it is one they are given: the entrance's and the view's names, and each item of the view in its
 * sections' order, by its kind, its name (the source's; a link's and a guidance page's own), the system it lives in,
 * the capability a view is read by or an action started by, and a link's address. A figure by its area's title, never
 * its value, which is a read of its system; a guidance page by its title alone. Neither the editors' lines nor the
 * sections' headings: no free text of an owned domain reaches a model until the installation's rule says it may (D95
 * item 7), and nobody has said that an entrance's lines may. The view's tools and assistants (D176 item 2: what an
 * entrance sets out is what the assistant reaches) are not in the reading, since each is asked of its source: the
 * caller hands the ones the reader may run or ask (`asked`), and each stands where the page draws it, by its name, its
 * system and, for a tool, what its author says it is for and its key in its source, by which the assistant may prepare
 * its start for the reader (D176 item 3). A view the reading does not have (an address's `?view=` that
 * is gone) gives way to the one that opens first, as the page does.
 */
export function shownOfReading(
  reading: EntranceReading,
  view: string | undefined,
  asked: { tools?: readonly EntranceReadTool[]; assistants?: readonly EntranceReadAssistant[] } = {},
): EntranceShown {
  const shown =
    reading.views.find(v => v.key === view) ??
    reading.views.find(v => v.key === reading.opensFirst) ??
    reading.views[0];
  return {
    name: reading.name,
    ...(shown ? { part: shown.name } : {}),
    things: (shown?.sections ?? []).flatMap(section => {
      const here = <T extends { view: string; section: string }>(placed: readonly T[] = []) =>
        placed.filter(p => p.view === shown!.key && p.section === section.key);
      return [...section.items, ...here(asked.tools), ...here(asked.assistants)]
        .sort((a, b) => a.order - b.order)
        .map((item): EntranceShown['things'][number] => {
          switch (item.kind) {
            case 'view':
            case 'action':
              return {
                kind: item.kind,
                name: item.name,
                source: item.source,
                connector: item.connector,
                capability: item.capability,
              };
            case 'figure':
              return { kind: 'figure', name: item.name, source: item.source, connector: item.connector };
            case 'tool':
              return {
                kind: 'tool',
                name: item.name,
                source: item.source,
                connector: item.connector,
                ref: item.tool,
                ...(item.description ? { description: item.description } : {}),
              };
            case 'assistant':
              return { kind: 'assistant', name: item.name, source: item.source, connector: item.connector };
            case 'link':
              return { kind: 'link', name: item.name, address: item.address };
            case 'page':
              return { kind: 'page', name: item.name };
          }
        });
    }),
  };
}
/**
 * A guidance page as it is told beyond itself (`EntranceShown`): by its title and its entrance's name, and that it holds
 * text that is not told. Whether a published page's text may be given to Clew's assistant is the product owner's open
 * question (D178, "Not established"), so nothing of its blocks is.
 */
export const shownOfPage = (entrance: string, title: string): EntranceShown => ({
  name: title,
  within: entrance,
  things: [],
  withheld: true,
});
/**
 * How one item of a document is resolved for a reader, wherever it is placed: against what the catalogue answered for
 * them, or, for a page, against the document's own pages; undefined when it resolves to nothing. An assistant and a
 * tool are left for their own reads.
 */
function resolver(slug: string, document: EntranceOutline, answer: CatalogueAnswer) {
  const found = lookups(answer);
  const pages = new Map((document.pages ?? []).map(page => [page.key, page]));
  return (item: EntranceItem, order: number): EntranceReadItem | undefined => {
    const line = item.line ? { line: item.line } : {};
    switch (item.kind) {
      case 'view': {
        const view = found.views.get(item.capability);
        return view
          ? {
              kind: 'view',
              key: item.key,
              ref: entranceItemRef(item),
              order,
              capability: item.capability,
              name: view.name,
              connector: view.connector,
              source: view.source,
              ...line,
              path: viewPath(view),
            }
          : undefined;
      }
      case 'figure': {
        const figure = found.figures.get(`${item.connector}/${item.area}`);
        return figure
          ? {
              kind: 'figure',
              key: item.key,
              ref: entranceItemRef(item),
              order,
              connector: item.connector,
              area: item.area,
              name: figure.name,
              source: figure.source,
              ...line,
            }
          : undefined;
      }
      case 'action': {
        const action = found.actions.get(item.capability);
        return action
          ? {
              kind: 'action',
              key: item.key,
              ref: entranceItemRef(item),
              order,
              capability: item.capability,
              name: action.name,
              connector: action.connector,
              source: action.source,
              ...line,
            }
          : undefined;
      }
      case 'link':
        return {
          kind: 'link',
          key: item.key,
          ref: entranceItemRef(item),
          order,
          address: item.address,
          name: item.name,
          ...line,
        };
      case 'page': {
        const page = pages.get(item.page);
        return page
          ? {
              kind: 'page',
              key: item.key,
              ref: entranceItemRef(item),
              order,
              page: page.key,
              slug: page.slug,
              name: page.title,
              ...line,
              path: pagePath(slug, page.slug),
            }
          : undefined;
      }
      case 'assistant':
      case 'tool':
        return undefined;
    }
  };
}
/**
 * The pages of an entrance in the order it places them (for the menu of pages a page draws): by its views, sections and
 * items, each once, and then the pages it places nowhere in a view, in the document's order.
 */
export function pagesInOrder(document: EntranceDocument): EntrancePage[] {
  const pages = new Map((document.pages ?? []).map(page => [page.key, page]));
  const placed = placedItems(document).flatMap(({ item }) => (item.kind === 'page' ? [item.page] : []));
  return [...new Set([...placed, ...pages.keys()])].flatMap(key => {
    const page = pages.get(key);
    return page ? [page] : [];
  });
}
/**
 * One published guidance page resolved for a reader: every card that leads somewhere resolved as an entrance's item
 * is and left out when it resolves to nothing (a group of cards with none left with it), a contact person as the
 * directory answered for the reader (`contacts`, by the block's id) or left out, and a block of a kind not usable yet
 * never drawn.
 */
export function resolvePage(
  slug: string,
  document: EntranceDocument,
  page: EntrancePage,
  answer: CatalogueAnswer,
  contacts: ReadonlyMap<string, EntranceContactPerson | undefined>,
): EntrancePageReading {
  const resolve = resolver(slug, document, answer);
  const blocks = page.blocks.flatMap((entry): EntranceReadBlock[] => {
    switch (entry.kind) {
      case 'cards': {
        const cards = entry.cards.flatMap((card, order): EntranceReadPageCard[] => {
          if (!('item' in card)) return [card];
          const item = resolve(card.item, order);
          return item && item.kind !== 'figure' ? [{ id: card.id, item }] : [];
        });
        return cards.length
          ? [{ kind: 'cards', id: entry.id, ...(entry.layout ? { layout: entry.layout } : {}), cards }]
          : [];
      }
      case 'contact': {
        const person = contacts.get(entry.id);
        return person ? [{ kind: 'contact', id: entry.id, ...(entry.line ? { line: entry.line } : {}), person }] : [];
      }
      case 'files':
      case 'assistant':
        return [];
      default:
        return [entry];
    }
  });
  return {
    entrance: { slug, name: document.name, path: `/entrances/${slug}` },
    key: page.key,
    slug: page.slug,
    title: page.title,
    ...(page.line ? { line: page.line } : {}),
    path: pagePath(slug, page.slug),
    pages: pagesInOrder(document).map(p => ({
      key: p.key,
      slug: p.slug,
      title: p.title,
      path: pagePath(slug, p.slug),
    })),
    blocks,
  };
}
/** A placed assistant as the reader gets it, where it is drawn, or undefined when the sources do not list it for them. */
function readAssistant(
  { view, section, order, item }: PlacedItem,
  listed: ReadonlyMap<string, CatalogueAssistant>,
): EntranceReadAssistant | undefined {
  const assistant = item.kind === 'assistant' ? listed.get(item.id) : undefined;
  return assistant
    ? {
        kind: 'assistant',
        key: item.key,
        ref: entranceItemRef(item),
        view,
        section,
        order,
        id: assistant.id,
        name: assistant.name,
        connector: assistant.connector,
        source: assistant.source,
        ...(item.line ? { line: item.line } : {}),
      }
    : undefined;
}
/** A placed tool as the reader gets it, where it is drawn, or undefined when its source did not answer it for them. */
function readTool(
  { view, section, order, item }: PlacedItem,
  answered: ReadonlyMap<string, CatalogueTool>,
): EntranceReadTool | undefined {
  const tool = item.kind === 'tool' ? answered.get(item.id) : undefined;
  return tool
    ? {
        kind: 'tool',
        key: item.key,
        ref: entranceItemRef(item),
        view,
        section,
        order,
        id: tool.id,
        connector: tool.connector,
        tool: tool.tool,
        name: tool.name,
        ...(tool.description ? { description: tool.description } : {}),
        model: tool.model,
        kept: tool.kept,
        source: tool.source,
        ...(item.line ? { line: item.line } : {}),
      }
    : undefined;
}
/** The document's assistants the reader may ask, each where it is drawn; one the sources did not list is left out. */
export function resolveAssistants(
  document: EntranceDocument,
  listed: readonly CatalogueAssistant[],
): EntranceReadAssistant[] {
  const byId = new Map(listed.map(a => [a.id, a]));
  return placedItems(document).flatMap(placed => {
    const assistant = readAssistant(placed, byId);
    return assistant ? [assistant] : [];
  });
}
/**
 * The document's tools the reader may run, each where it is drawn (D179 item 2): those whose declaration the source
 * answered for them (`answered`, by id), with what it says of the tool now; one it did not answer is left out (D175
 * item 5).
 */
export function resolveTools(document: EntranceDocument, answered: readonly CatalogueTool[]): EntranceReadTool[] {
  const byId = new Map(answered.map(t => [t.id, t]));
  return placedItems(document).flatMap(placed => {
    const tool = readTool(placed, byId);
    return tool ? [tool] : [];
  });
}
/**
 * What resolves a placed thing for a reader: a document's views, and its guidance pages by key, address name and title,
 * with nothing of their blocks. A published document is one, and so is the outline read without its pages' blocks.
 */
export type EntranceOutline = Pick<EntranceDocument, 'views'> & {
  pages?: ReadonlyArray<Pick<EntrancePage, 'key' | 'slug' | 'title'>>;
};
/** A thing of an entrance's views as its card is drawn for a reader: an item, an assistant or a tool. */
export type EntranceCardRead = EntranceReadItem | EntranceReadAssistant | EntranceReadTool;
/**
 * Where a reference stands in the document's views: its first placement there, in the views', sections' and items'
 * order, or undefined. Only the views' items are starred: a guidance page's card is not, and what a page's card leads
 * to is found here only where a view places it too.
 */
export const placedRef = (document: Pick<EntranceDocument, 'views'>, ref: string): PlacedItem | undefined =>
  placedItems(document).find(placed => entranceItemRef(placed.item) === ref);
/**
 * One placed thing resolved for a reader as the entrance's own read resolves it (`resolveReading`, `resolveAssistants`,
 * `resolveTools`): what its card draws, or undefined when it resolves to nothing for them. An assistant and a tool only
 * where the answer holds what the sources said of them.
 */
export function resolvePlaced(
  slug: string,
  document: EntranceOutline,
  placed: PlacedItem,
  answer: CatalogueAnswer,
): EntranceCardRead | undefined {
  switch (placed.item.kind) {
    case 'assistant':
      return readAssistant(placed, new Map((answer.assistants ?? []).map(a => [a.id, a])));
    case 'tool':
      return readTool(placed, new Map((answer.tools ?? []).map(t => [t.id, t])));
    default:
      return resolver(slug, document, answer)(placed.item, placed.order);
  }
}
/**
 * Of a person's stars, those whose thing is placed in the views of its entrance's outline (`outlines`, by entrance id):
 * with the published outlines, every star but those whose thing has left its entrance or whose entrance is not
 * published; with the outlines the person may read now, the stars that count towards the most they keep
 * (`FAVOURITES_MAX`).
 */
export function starsPlacedIn<S extends { entrance: string; ref: string }>(
  stars: readonly S[],
  outlines: ReadonlyMap<string, Pick<EntranceDocument, 'views'>>,
): S[] {
  const refs = new Map(
    [...outlines].map(([entrance, outline]) => [
      entrance,
      new Set(placedItems(outline).map(placed => entranceItemRef(placed.item))),
    ]),
  );
  return stars.filter(star => refs.get(star.entrance)?.has(star.ref));
}
/** The kind a reference names, by what comes before its first `:`, or undefined for none of the closed list. */
export function refKind(ref: string): EntranceItemKind | undefined {
  const kind = ref.slice(0, ref.indexOf(':'));
  return (ENTRANCE_ITEM_KINDS as readonly string[]).includes(kind) ? (kind as EntranceItemKind) : undefined;
}
/** The key of a new entrance's first view: the editor's page draws every other key, unlike those it holds. */
export const FIRST_VIEW_KEY = 'view-1';
/**
 * The view a new entrance is made with when no document is taken in, so it never stands without one: named as the
 * entrance, as much of its name as a view's name may hold, opened first for everyone, and with no section yet.
 */
export function firstView(name: string): EntranceView {
  return {
    key: FIRST_VIEW_KEY,
    name: Array.from(name).slice(0, ENTRANCE_VIEW_NAME_MAX).join('').trim(),
    opensFirstFor: { mode: 'all' },
    sections: [],
  };
}
/** The ids of the document's tools, each once, in the order they are placed: what is checked with a declaration. */
export const placedTools = (document: EntranceDocument): string[] => [
  ...new Set(placements(document).flatMap(({ item }) => (item.kind === 'tool' ? [item.id] : []))),
];
/**
 * Each item's check for the editor reading the draft (the system design, section 4): whether it resolves for them, and
 * the source's name and label when it does. A link always resolves; an assistant and a tool only where the sources
 * were asked, and one whose system did not answer is said to be `silent`, with the system's label and no name.
 */
export function itemChecks(document: EntranceDocument, answer: CatalogueAnswer): Record<string, EntranceItemCheck> {
  const check = checker(answer, document);
  return Object.fromEntries(placements(document).map(({ item }) => [item.key, check(item)]));
}
/**
 * The checks with a name and a system given to each view, figure and action that does not resolve for the editor and
 * that `named` names for them: one whose connector they may know of (the catalogue's `named`). It still does not
 * resolve. An assistant, a tool, a page and a link are left as they are.
 */
export function namedUnresolved(
  document: EntranceDocument,
  checks: Record<string, EntranceItemCheck>,
  named: (target: ReachTarget) => { name: string; source: string } | undefined,
): Record<string, EntranceItemCheck> {
  const out = { ...checks };
  for (const { item } of placements(document)) {
    if (out[item.key]?.resolves !== false) continue;
    const target = reachTarget(item);
    const known = target && named(target);
    if (known) out[item.key] = { resolves: false, name: known.name, source: known.source };
  }
  return out;
}
/** The items that do not resolve for the person the catalogue answered for: what they may not place. */
export const unresolved = (items: readonly EntranceItem[], answer: CatalogueAnswer): EntranceItem[] => {
  const check = checker(answer);
  return items.filter(item => !check(item).resolves);
};
function checker(answer: CatalogueAnswer, document?: EntranceDocument) {
  const found = lookups(answer);
  const pages = new Map((document?.pages ?? []).map(page => [page.key, page]));
  const silentSources = new Map((answer.silent?.sources ?? []).map(s => [s.connector, s.source]));
  const silentTools = new Map((answer.silent?.tools ?? []).map(t => [t.id, t.source]));
  return (item: EntranceItem): EntranceItemCheck => {
    // A page is the entrance's own: it resolves for whoever may read the entrance, while the document holds it.
    if (item.kind === 'page') {
      const page = pages.get(item.page);
      return page ? { resolves: true, name: page.title } : { resolves: false };
    }
    const thing =
      item.kind === 'view'
        ? found.views.get(item.capability)
        : item.kind === 'figure'
          ? found.figures.get(`${item.connector}/${item.area}`)
          : item.kind === 'action'
            ? found.actions.get(item.capability)
            : item.kind === 'assistant'
              ? found.assistants.get(item.id)
              : item.kind === 'tool'
                ? found.tools.get(item.id)
                : undefined;
    if (item.kind === 'link') return { resolves: true, name: item.name };
    if (thing) return { resolves: true, name: thing.name, source: thing.source };
    // Its system did not answer: whether the editor may use it is not known, which is another thing than "not for you".
    const silent =
      item.kind === 'assistant'
        ? silentSources.get(item.id.slice(0, Math.max(item.id.indexOf(':'), 0)))
        : item.kind === 'tool'
          ? silentTools.get(item.id)
          : undefined;
    return silent ? { resolves: false, silent: true, source: silent } : { resolves: false };
  };
}
/** How many items of each kind the document holds, every view counted. */
export function itemCounts(document: EntranceDocument): Record<EntranceItemKind, number> {
  const counts = Object.fromEntries(ENTRANCE_ITEM_KINDS.map(kind => [kind, 0])) as Record<EntranceItemKind, number>;
  for (const { item } of placedItems(document)) counts[item.kind]++;
  return counts;
}
/**
 * The placements `after` makes that `before` did not: every item whose key is new, and every item whose key stays and
 * now points at something else. What an editor places must be offered to them, placement by placement, so a thing
 * placed once by someone who may use it cannot be placed again by someone who may not (the system design, section 7).
 */
export function placedAnew(before: EntranceDocument | null, after: EntranceDocument): EntranceItem[] {
  const had = new Map((before ? placements(before) : []).map(p => [p.item.key, entranceItemRef(p.item)]));
  return placements(after)
    .map(p => p.item)
    .filter(item => had.get(item.key) !== entranceItemRef(item));
}
/** Every item of the document, in its views and on the cards of its pages. */
export const everyItem = (document: EntranceDocument): EntranceItem[] => placements(document).map(p => p.item);
/** A value as JSON with every object's keys in order, so two documents read back from different stores compare equal. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
/**
 * What an audit row names an item by: its reference, and for a link only the origin of its address, since the rest of
 * an address an editor typed may carry anything.
 */
export function auditRef(item: EntranceItem): string {
  if (item.kind !== 'link') return entranceItemRef(item);
  try {
    return `link:${new URL(item.address).origin}`;
  } catch {
    return 'link';
  }
}
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
/**
 * What an audit row of a change or a publish says (D178 item 4): the kinds and references touched and which parts of
 * the document changed, never a text. By placement: `added` names the reference of every item whose key is new or now
 * points at something else, and `removed` of every item whose key is gone or pointed at something else, once per
 * placement, so a second placement of a thing is recorded; `changed` the references of items that stayed and moved or
 * got another line; `parts` which of the entrance's own parts changed (its name, its line, its audience, its views,
 * its sections). When an audience changes, the entrance's or a view's, the row carries it as it is now (`audience`,
 * `opensFirstFor` by view): roles, unit ids and group external ids, never a name, so that what an editor's counts were
 * taken over can be read back (D178 item 7).
 */
export function changeSummary(before: EntranceDocument | null, after: EntranceDocument) {
  const was = new Map((before ? placements(before) : []).map(p => [p.item.key, p]));
  const is = new Map(placements(after).map(p => [p.item.key, p]));
  const touched: EntranceItem[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [key, now] of is) {
    const then = was.get(key);
    if (!then) {
      touched.push(now.item);
      added.push(auditRef(now.item));
    } else if (entranceItemRef(then.item) !== entranceItemRef(now.item)) {
      touched.push(then.item, now.item);
      removed.push(auditRef(then.item));
      added.push(auditRef(now.item));
    } else if (canonical(then) !== canonical(now)) {
      touched.push(then.item, now.item);
      changed.push(auditRef(now.item));
    }
  }
  for (const [key, then] of was)
    if (!is.has(key)) {
      touched.push(then.item);
      removed.push(auditRef(then.item));
    }
  const shape = (document: EntranceDocument | null) =>
    canonical(
      (document?.views ?? []).map(view => ({
        key: view.key,
        name: view.name,
        opensFirstFor: view.opensFirstFor,
        sections: view.sections.map(s => s.key),
      })),
    );
  const sections = (document: EntranceDocument | null) =>
    canonical(
      (document?.views ?? []).flatMap(view =>
        view.sections.map(s => ({ key: s.key, heading: s.heading, line: s.line })),
      ),
    );
  const audienceChanged = canonical(before?.audience ?? null) !== canonical(after.audience);
  const opened = new Map((before?.views ?? []).map(view => [view.key, canonical(view.opensFirstFor)]));
  const opensFirstFor = Object.fromEntries(
    after.views
      .filter(view => opened.get(view.key) !== canonical(view.opensFirstFor))
      .map(view => [view.key, view.opensFirstFor]),
  );
  return {
    kinds: sorted(touched.map(item => item.kind)),
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.sort(),
    parts: [
      ...(before?.name !== after.name ? ['name'] : []),
      ...(before?.line !== after.line ? ['line'] : []),
      ...(audienceChanged ? ['audience'] : []),
      ...(shape(before) !== shape(after) ? ['views'] : []),
      ...(sections(before) !== sections(after) ? ['sections'] : []),
    ],
    ...(audienceChanged ? { audience: after.audience } : {}),
    ...(Object.keys(opensFirstFor).length ? { opensFirstFor } : {}),
    ...pagesSummary(before, after),
  };
}
/**
 * What an audit row says of the guidance pages (D178 item 4), when they changed: the keys of the pages added, removed
 * and changed, and the kinds of the blocks and parts added, removed or changed in them, by their ids. Never a title or
 * a text. Nothing when no page changed, so a row of an entrance without pages says what it said before pages were.
 */
function pagesSummary(before: EntranceDocument | null, after: EntranceDocument) {
  const was = new Map((before?.pages ?? []).map(page => [page.key, page]));
  const is = new Map((after.pages ?? []).map(page => [page.key, page]));
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  const kinds: string[] = [];
  const entries = (page: EntrancePage | undefined) =>
    new Map((page?.blocks ?? []).map((entry, at) => [entry.id, { entry, at }]));
  for (const key of new Set([...was.keys(), ...is.keys()])) {
    const then = was.get(key);
    const now = is.get(key);
    if (canonical(then ?? null) === canonical(now ?? null)) continue;
    (!then ? added : !now ? removed : changed).push(key);
    // An entry added, removed, changed or moved (its place is part of the page) has its kind named.
    const old = entries(then);
    const fresh = entries(now);
    for (const id of new Set([...old.keys(), ...fresh.keys()])) {
      const a = old.get(id);
      const b = fresh.get(id);
      if (!a || !b || a.at !== b.at || canonical(a.entry) !== canonical(b.entry))
        kinds.push(...(a ? [a.entry.kind] : []), ...(b ? [b.entry.kind] : []));
    }
  }
  if (!added.length && !removed.length && !changed.length) return {};
  return {
    pages: { added: added.sort(), removed: removed.sort(), changed: changed.sort() },
    blocks: sorted(kinds),
  };
}
/** The unit ids and group external ids the audiences name, each once, for their names to be read. */
export function audienceIds(audiences: readonly ConnectorAudience[]) {
  const units = new Set<string>();
  const groups = new Set<string>();
  for (const audience of audiences)
    if (audience.mode === 'selected') {
      for (const unit of audience.units ?? []) units.add(unit);
      for (const group of audience.groups ?? []) groups.add(group);
    }
  return { units: [...units].sort(), groups: [...groups].sort() };
}
/** Every audience a record's draft and editors name. */
export const documentAudiences = (document: EntranceDocument): ConnectorAudience[] => [
  document.audience,
  ...document.views.map(view => view.opensFirstFor),
];
/**
 * The fewest people an audience must hold for Clew to say how many of them a thing is offered to, or that it is offered
 * to nobody (D178 item 7): under it an editor who sets the draft's audience to a small group would learn what one or two
 * people may use. Five, chosen by the builders; the product owner has not chosen the number. The audit row of every
 * change of an audience names it, so a probe can be read back.
 */
export const ENTRANCE_REACH_FLOOR = 5;
/** Whether a count over an audience of `of` people may be said: at or above the floor. */
export const sayable = (of: number) => of >= ENTRANCE_REACH_FLOOR;
/**
 * What a count asks about an item or an offer (D178 item 7): a view, an action or a figure, which Clew narrows by what
 * it holds. An assistant and a tool are for their source to decide and a link points at nothing of Clew's, so none of
 * them is counted.
 */
export const reachTarget = (item: EntranceItemTarget): ReachTarget | undefined =>
  item.kind === 'view' || item.kind === 'action'
    ? { kind: item.kind, capability: item.capability }
    : item.kind === 'figure'
      ? { kind: 'figure', connector: item.connector, area: item.area }
      : undefined;
/** Whether an item of an entrance points at a thing a connector's changed manifest takes away, and why. */
function lostBy(item: EntranceItem, connector: string, losses: readonly ManifestLoss[]) {
  for (const loss of losses) {
    if (loss.kind === 'assistant' || loss.kind === 'tool') {
      if (item.kind === loss.kind && item.id.startsWith(connector + ':')) return loss.reason;
    } else if (loss.kind === 'figure') {
      if (item.kind === 'figure' && item.connector === connector && item.area === loss.area) return loss.reason;
    } else if ((item.kind === 'view' || item.kind === 'action') && item.kind === loss.kind)
      if (item.capability === loss.capability) return loss.reason;
  }
  return undefined;
}
/**
 * The items of every entrance, draft and published, that a connector's changed manifest would break (the system design,
 * section 4: the editor is told): one per entrance and thing pointed at, with the documents it is placed in and why. By
 * the entrance's address name, then the reference. Nothing about a person, and nothing is repaired.
 */
export function brokenPlacements(
  records: ReadonlyArray<Pick<EntranceRecord, 'slug' | 'draft' | 'published'>>,
  connector: string,
  losses: readonly ManifestLoss[],
): ManifestBreak[] {
  if (!losses.length) return [];
  const found = new Map<string, ManifestBreak>();
  for (const record of records)
    for (const [place, document] of [
      ['draft', record.draft],
      ['published', record.published],
    ] as const) {
      if (!document) continue;
      for (const { item } of placements(document)) {
        if (item.kind === 'link' || item.kind === 'page') continue;
        const reason = lostBy(item, connector, losses);
        if (!reason) continue;
        const ref = entranceItemRef(item);
        const key = `${record.slug}\u0000${ref}`;
        const known = found.get(key);
        if (known) {
          if (!known.placed.includes(place)) known.placed.push(place);
        } else
          found.set(key, {
            entrance: { slug: record.slug, name: record.draft.name },
            placed: [place],
            kind: item.kind,
            ref,
            reason,
          });
      }
    }
  return [...found.values()].sort((a, b) =>
    a.entrance.slug !== b.entrance.slug ? (a.entrance.slug < b.entrance.slug ? -1 : 1) : a.ref < b.ref ? -1 : 1,
  );
}

/** A unit and every unit above it, nearest first; a unit the tree does not hold is its own chain. */
export function unitChain(tree: ReadonlyMap<string, string | null>, unit: string): string[] {
  const chain: string[] = [];
  for (let at: string | null | undefined = unit; at && !chain.includes(at); at = tree.get(at)) chain.push(at);
  return chain;
}
const byName = (a: { id: string; name: string }, b: { id: string; name: string }) =>
  a.name.localeCompare(b.name, 'sv') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/**
 * Who holds a position nearest a reader (a contact block's `position` role, D178 item 9): of the people who hold it,
 * the one whose unit lies closest above the reader's own in the organisation's tree. The reader's own unit first, then
 * the unit above it, and so on to the top; at each step a holder of any unit at or below that unit counts. Two at the
 * same distance are taken by name, then id. The reader is never their own contact. Nobody when no holder shares a unit
 * above with the reader.
 */
export function nearestHolder(
  tree: ReadonlyMap<string, string | null>,
  readerUnit: string,
  readerId: string,
  holders: ReadonlyArray<{ id: string; name: string; units: readonly string[] }>,
): string | undefined {
  const distance = new Map(unitChain(tree, readerUnit).map((unit, i) => [unit, i]));
  let best: { id: string; name: string; at: number } | undefined;
  for (const holder of holders) {
    if (holder.id === readerId) continue;
    let at = Infinity;
    for (const unit of holder.units) {
      const shared = unitChain(tree, unit).find(above => distance.has(above));
      if (shared !== undefined) at = Math.min(at, distance.get(shared)!);
    }
    if (at === Infinity) continue;
    if (!best || at < best.at || (at === best.at && byName(holder, best) < 0)) best = { ...holder, at };
  }
  return best?.id;
}
/**
 * Who leads for a reader (a contact block's `manager` role): whoever leads the reader's own unit, or else the nearest
 * unit above it that somebody leads, the reader never counting as their own. Two who lead one unit are taken by name,
 * then id.
 */
export function nearestLead(
  tree: ReadonlyMap<string, string | null>,
  readerUnit: string,
  readerId: string,
  leads: ReadonlyMap<string, ReadonlyArray<{ id: string; name: string }>>,
): string | undefined {
  for (const unit of unitChain(tree, readerUnit)) {
    const found = (leads.get(unit) ?? []).filter(person => person.id !== readerId).sort(byName)[0];
    if (found) return found.id;
  }
  return undefined;
}
/** Every contact block of a page, by its id, for the directory to be asked who holds each role for the reader. */
export const contactBlocks = (page: EntrancePage) =>
  page.blocks.flatMap(entry => (entry.kind === 'contact' ? [entry] : []));
