import type { ConnectorAudience, ManifestBreak, ManifestLoss } from '@clew/contracts';
import {
  ENTRANCE_BLOCKS_NOT_YET,
  ENTRANCE_DOCUMENT_MAX,
  ENTRANCE_ITEMS_MAX,
  ENTRANCE_ITEM_KINDS,
  ENTRANCE_PAGE_REFERENCES_MAX,
  ENTRANCE_VIEW_FIGURES_MAX,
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
  type EntranceReadItem,
  type EntranceReadPageCard,
  type EntranceReading,
  type EntranceView,
} from '@clew/contracts/entrances';
import type {
  CatalogueAction,
  CatalogueAssistant,
  CatalogueFigure,
  CatalogueView,
  EntranceRecord,
  ReachTarget,
} from './ports';

/**
 * The entrances module's pure rules (D165): what a document must be, how it is resolved for one reader against what
 * the catalogue answers for them, which view opens first, and what an audit row says of a change. No I/O, no clock.
 */

/** An item where it stands: the view and section it is in and its place among the section's items. */
export interface PlacedItem {
  view: string;
  section: string;
  order: number;
  item: EntranceItem;
}
/** What the catalogue answered for one person, as the resolution reads it. Assistants only where they were asked. */
export interface CatalogueAnswer {
  views: readonly CatalogueView[];
  figures: readonly CatalogueFigure[];
  actions: readonly CatalogueAction[];
  assistants?: readonly CatalogueAssistant[];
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
      return { kind: 'contact', id: entry.id, role: entry.role, ...optional('line', entry.line) };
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
export const placedItems = (document: EntranceDocument): PlacedItem[] =>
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
 * contract bounds its shape; this holds what the contract cannot say.
 */
export function documentProblem(document: EntranceDocument): string | undefined {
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
  const problem = pagesProblem(document, taken);
  if (problem) return problem;
  if (JSON.stringify(document).length > ENTRANCE_DOCUMENT_MAX)
    return 'Ingången är för stor för att sparas. Korta texterna eller dela upp innehållet på färre sidor.';
  return undefined;
}
const SAME_KEY = 'Två delar av ingången har samma nyckel.';
const SAME_ID = 'Två delar av en sida har samma nyckel.';
/** Why a kind of block cannot be used yet (D165, "Not established"), in Swedish for the editor. */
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
function pagesProblem(document: EntranceDocument, taken: (key: string) => boolean): string | undefined {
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
      const problem = entryProblem(entry, own, taken);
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
): string | undefined {
  if (entry.kind !== 'part' && ENTRANCE_BLOCKS_NOT_YET.includes(entry.kind)) return NOT_YET[entry.kind];
  const text = (value: string | undefined) => (value ? markdownProblem(value) : undefined);
  switch (entry.kind) {
    case 'part':
      return entry.heading && entry.short ? undefined : 'Ge varje del av en sida en rubrik och ett kort namn.';
    case 'text':
      return entry.text ? markdownProblem(entry.text) : 'En text på en sida är tom.';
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
        const problem = markdownProblem(column.text);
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
        const problem = markdownProblem(option.text);
        if (problem) return problem;
      }
      return undefined;
    case 'questions':
      return questionsProblem(entry, own, text);
    case 'copy':
      return entry.text ? undefined : 'En text att kopiera är tom.';
    case 'contact':
      return entry.role.kind === 'position' && !entry.role.code.trim() ? 'Välj en befattning.' : undefined;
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
  return undefined;
}
/**
 * Code, which Markdown draws as it is written: a fenced block or an inline span. What is in it is no tag or link. A
 * backtick escaped with a backslash opens no span, so it is never taken for one: what follows it is read as text.
 */
const withoutCode = (markdown: string) =>
  markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm, '')
    .replace(/(?<![\\`])(`+)(?!`)[^`]*?(?<!\\)\1(?!`)/g, '');
/** An address a link may lead to: the web, an e-mail, a page inside Clew (never `//…`, another host), or a part of this page. */
const ALLOWED_ADDRESS = /^(https?:\/\/\S+|mailto:\S+|\/(?!\/)\S*|#[\w-]+)$/i;
const addressOf = (destination: string) => destination.replace(/^<|>$/g, '');
/**
 * Why a text breaks the Markdown rule (`@clew/contracts/entrances`), in Swedish for the editor, or undefined. Read by
 * its spelling, with no Markdown parser: raw HTML (a tag, a comment, a declaration) outside code, a picture, a link or
 * a reference whose address is not one that is allowed, an autolink of another scheme, and a heading of the first or
 * second level, whose place is a part of the page. The page draws Markdown without raw HTML and holds every address to
 * the same rule, so what this misses is not run.
 */
export function markdownProblem(markdown: string): string | undefined {
  const plain = withoutCode(markdown);
  for (const [, inside] of plain.matchAll(/<([A-Za-z!?/][^<>]*)>?/g)) {
    const autolink = /^(https?:\/\/|mailto:)[^\s<>]*$/i.test(inside!) || /^[^\s<>@]+@[^\s<>@]+$/.test(inside!);
    if (!autolink) return /^[a-z][\w+.-]*:/i.test(inside!) ? LINK_PROBLEM : 'En text får inte innehålla HTML.';
  }
  if (/!\[[^\]]*\]\s*[([]/.test(plain)) return 'En text får inte innehålla bilder.';
  const destinations = [
    ...[...plain.matchAll(/\]\(\s*(<[^>]*>|[^\s)]*)/g)].map(m => m[1]!),
    ...[...plain.matchAll(/^ {0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)/gm)].map(m => m[1]!),
  ];
  for (const destination of destinations) if (!ALLOWED_ADDRESS.test(addressOf(destination))) return LINK_PROBLEM;
  const lines = plain.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const above = i > 0 ? lines[i - 1]!.trim() : '';
    const paragraph = above !== '' && !/^([-*+>]|\d+[.)]|#|\|)/.test(above);
    if (/^ {0,3}#{1,2}(\s|$)/.test(line) || (paragraph && /^ {0,3}(=+|-+)\s*$/.test(line))) return HEADING_PROBLEM;
  }
  return undefined;
}
const LINK_PROBLEM =
  'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, eller till en sida i Clew.';
const HEADING_PROBLEM = 'Rubriker på första och andra nivån görs med en ny del på sidan, inte i en text.';
/** Why a draft cannot be published, or undefined when it can: a reader's page needs a view to open. */
export const publishProblem = (document: EntranceDocument): string | undefined =>
  document.views.length ? undefined : 'Ingången behöver minst en vy för att kunna publiceras.';
/**
 * The view that opens first for a reader (D165 item 5): of the views whose audience names people, the first in order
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
});
/** Clew's page a view opens at: the read's own page where it has one, else its page under `/tools`. */
export const viewPath = (view: Pick<CatalogueView, 'capability' | 'page'>) =>
  view.page ?? `/tools/${encodeURIComponent(view.capability)}`;
/**
 * The published document resolved for one reader (the system design, section 6): every item against what the catalogue
 * answered for them, dropped when it resolves to nothing, for whatever reason. Assistants are left for their own read.
 * A section with nothing left is left out unless it holds an assistant, which may still arrive.
 */
export function resolveReading(
  slug: string,
  document: EntranceDocument,
  answer: CatalogueAnswer,
  inAudience: (audience: ConnectorAudience) => boolean,
): EntranceReading {
  const resolve = resolver(slug, document, answer);
  return {
    slug,
    name: document.name,
    ...(document.line ? { line: document.line } : {}),
    opensFirst: opensFirst(document.views, inAudience)!,
    views: document.views.map(view => ({
      key: view.key,
      name: view.name,
      sections: view.sections.flatMap(section => {
        const items = section.items.flatMap((item, order) => {
          const resolved = resolve(item, order);
          return resolved ? [resolved] : [];
        });
        return items.length || section.items.some(item => item.kind === 'assistant')
          ? [{ key: section.key, heading: section.heading, ...(section.line ? { line: section.line } : {}), items }]
          : [];
      }),
    })),
  };
}
/** A guidance page's address in Clew: under its entrance (D165 item 8). */
export const pagePath = (entrance: string, page: string) => `/entrances/${entrance}/${page}`;
/**
 * How one item of a document is resolved for a reader, wherever it is placed: against what the catalogue answered for
 * them, or, for a page, against the document's own pages; undefined when it resolves to nothing. An assistant is left
 * for its own read.
 */
function resolver(slug: string, document: EntranceDocument, answer: CatalogueAnswer) {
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
        return { kind: 'link', key: item.key, order, address: item.address, name: item.name, ...line };
      case 'page': {
        const page = pages.get(item.page);
        return page
          ? {
              kind: 'page',
              key: item.key,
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
/** The document's assistants the reader may ask, each where it is drawn; one the sources did not list is left out. */
export function resolveAssistants(
  document: EntranceDocument,
  listed: readonly CatalogueAssistant[],
): EntranceReadAssistant[] {
  const byId = new Map(listed.map(a => [a.id, a]));
  return placedItems(document).flatMap(({ view, section, order, item }) => {
    if (item.kind !== 'assistant') return [];
    const assistant = byId.get(item.id);
    return assistant
      ? [
          {
            kind: 'assistant' as const,
            key: item.key,
            view,
            section,
            order,
            id: assistant.id,
            name: assistant.name,
            connector: assistant.connector,
            source: assistant.source,
            ...(item.line ? { line: item.line } : {}),
          },
        ]
      : [];
  });
}
/**
 * Each item's check for the editor reading the draft (the system design, section 4): whether it resolves for them, and
 * the source's name and label when it does. A link always resolves; an assistant only where the sources were asked.
 */
export function itemChecks(document: EntranceDocument, answer: CatalogueAnswer): Record<string, EntranceItemCheck> {
  const check = checker(answer, document);
  return Object.fromEntries(placements(document).map(({ item }) => [item.key, check(item)]));
}
/** The items that do not resolve for the person the catalogue answered for: what they may not place. */
export const unresolved = (items: readonly EntranceItem[], answer: CatalogueAnswer): EntranceItem[] => {
  const check = checker(answer);
  return items.filter(item => !check(item).resolves);
};
function checker(answer: CatalogueAnswer, document?: EntranceDocument) {
  const found = lookups(answer);
  const pages = new Map((document?.pages ?? []).map(page => [page.key, page]));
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
              : undefined;
    if (item.kind === 'link') return { resolves: true, name: item.name };
    return thing ? { resolves: true, name: thing.name, source: thing.source } : { resolves: false };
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
 * What an audit row of a change or a publish says (D165 item 4): the kinds and references touched and which parts of
 * the document changed, never a text. By placement: `added` names the reference of every item whose key is new or now
 * points at something else, and `removed` of every item whose key is gone or pointed at something else, once per
 * placement, so a second placement of a thing is recorded; `changed` the references of items that stayed and moved or
 * got another line; `parts` which of the entrance's own parts changed (its name, its line, its audience, its views,
 * its sections). When an audience changes, the entrance's or a view's, the row carries it as it is now (`audience`,
 * `opensFirstFor` by view): roles, unit ids and group external ids, never a name, so that what an editor's counts were
 * taken over can be read back (D165 item 7).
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
 * What an audit row says of the guidance pages (D165 item 4), when they changed: the keys of the pages added, removed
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
 * to nobody (D165 item 7): under it an editor who sets the draft's audience to a small group would learn what one or two
 * people may use. Five, chosen by the builders; the product owner has not chosen the number. The audit row of every
 * change of an audience names it, so a probe can be read back.
 */
export const ENTRANCE_REACH_FLOOR = 5;
/** Whether a count over an audience of `of` people may be said: at or above the floor. */
export const sayable = (of: number) => of >= ENTRANCE_REACH_FLOOR;
/**
 * What a count asks about an item or an offer (D165 item 7): a view, an action or a figure, which Clew narrows by what
 * it holds. An assistant is for its source to decide and a link points at nothing of Clew's, so neither is counted.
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
    if (loss.kind === 'assistant') {
      if (item.kind === 'assistant' && item.id.startsWith(connector + ':')) return loss.reason;
    } else if (loss.kind === 'figure') {
      if (item.kind === 'figure' && item.connector === connector && item.area === loss.area) return loss.reason;
    } else if (item.kind === loss.kind && item.capability === loss.capability) return loss.reason;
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
 * Who holds a position nearest a reader (a contact block's `position` role, D165 item 9): of the people who hold it,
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
