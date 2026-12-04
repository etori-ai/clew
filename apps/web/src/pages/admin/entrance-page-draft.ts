import {
  ENTRANCE_PAGE_BLOCKS_MAX,
  ENTRANCE_PAGES_MAX,
  ENTRANCE_SECTION_ITEMS_MAX,
  ENTRANCE_ITEMS_MAX,
  entranceItemRef,
  type EntranceContactRole,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceOffer,
  type EntrancePage,
  type EntrancePageCard,
  type EntrancePageEntry,
  type EntranceReadBlock,
  type EntranceReadPageCard,
} from '@clew/contracts/entrances';
import { draftProblems, drawKey, isAddress, isSlug, lineOf, type ProblemAt } from './entrance-draft';

/**
 * A guidance page's draft as its editor changes it (D165 items 3 and 8; boards 17 and 17b): a page is part of the
 * entrance's one document, so each change here is a function from one document to the next and never changes the one
 * it is given, as `entrance-draft.ts` is for views, sections and items. Here too are the words the editor reads (what
 * each kind of block is called and is for), the problems the browser finds before a change is sent, in the server's own
 * words (`apps/server/src/modules/entrances/domain.ts`), and the page as its reader will get it (`draftPreview`), which
 * the editor's canvas draws. Imports no React and no query, so a unit test loads it on its own.
 */

export type EntryKind = EntrancePageEntry['kind'];
export type Entry<K extends EntryKind = EntryKind> = Extract<EntrancePageEntry, { kind: K }>;
/**
 * What the editor may add, in board 17b's order: a new part, and the nine kinds of block a draft may hold. Files and an
 * assistant are in the format and refused in a draft (D165, "Not established"), so they are not offered.
 */
export const ADDABLE = [
  'part',
  'text',
  'notice',
  'cards',
  'comparison',
  'checklist',
  'chooser',
  'questions',
  'copy',
  'contact',
] as const satisfies readonly EntryKind[];
export type AddableKind = (typeof ADDABLE)[number];
/** What an entry is called, over its fields and in its place's words ("Notis, 4 av 9"). */
export const KIND_NAME: Record<EntryKind, string> = {
  part: 'Del',
  text: 'Text',
  notice: 'Notis',
  cards: 'Kort',
  comparison: 'Jämförelse',
  checklist: 'Checklista',
  chooser: 'Väljare',
  questions: 'Frågor med utfall',
  copy: 'Text att kopiera',
  files: 'Filer',
  contact: 'Kontaktperson',
  assistant: 'Assistent',
};
/** An entry named as the thing it is, for a question about it: "Ta bort notisen?". */
export const KIND_THE: Record<EntryKind, string> = {
  part: 'delen',
  text: 'texten',
  notice: 'notisen',
  cards: 'korten',
  comparison: 'jämförelsen',
  checklist: 'checklistan',
  chooser: 'väljaren',
  questions: 'frågorna',
  copy: 'texten att kopiera',
  files: 'filerna',
  contact: 'kontaktpersonen',
  assistant: 'assistenten',
};
/**
 * The removal's question and what it says (every kind): "Ta bort notisen?", and under it the entry's place and first
 * words and what removing it does.
 */
export function removalWords(
  entry: EntrancePageEntry,
  place: string,
  summary: string,
): { title: string; description: string } {
  const the = KIND_THE[entry.kind];
  return {
    title: `Ta bort ${the}?`,
    description: `${place}${summary ? `: ${summary}` : ''}. ${the[0]!.toUpperCase()}${the.slice(1)} tas bort ur sidan i utkastet.`,
  };
}
/** The Blocks tab's "Lägg till": each kind's name and the one line that says what it is for (board 17b). */
export const ADD_WORDS: Record<AddableKind, { label: string; about: string }> = {
  part: { label: 'Ny del', about: 'Rubrik, och kort namn i sidans meny' },
  text: { label: 'Text', about: 'Stycken, listor, mellanrubriker och citat' },
  notice: { label: 'Notis', about: 'Viktigt att veta, ett tips eller en varning' },
  cards: { label: 'Kort', about: 'En grupp kort, med eller utan länk vidare' },
  comparison: { label: 'Jämförelse', about: 'Gör så och undvik, eller före och efter' },
  checklist: { label: 'Checklista', about: 'Punkter i grupper, med räknare' },
  chooser: { label: 'Väljare', about: 'Välj en situation, som lista eller flikar' },
  questions: { label: 'Frågor med utfall', about: 'Ett test, eller en bedömning med resultat' },
  copy: { label: 'Text att kopiera', about: 'En mening eller en prompt' },
  contact: { label: 'Kontaktperson', about: 'Rätt person ur katalogen för läsaren' },
};
/** A notice's tone, as its field offers it. */
export const TONE_WORDS = { info: 'Viktigt att veta', tip: 'Tips', warning: 'Varning' } as const;
/** How a group of cards is drawn. */
export const LAYOUT_WORDS = { grid: 'Sida vid sida', steps: 'Steg i ordning', folds: 'Utfällbara' } as const;

// --- Pages ---------------------------------------------------------------------------------------------------------

export const pageByKey = (document: EntranceDocument, key: string | null | undefined) =>
  document.pages?.find(page => page.key === key);
export const pageBySlug = (document: EntranceDocument, slug: string | null | undefined) =>
  document.pages?.find(page => page.slug === slug);
const mapPage = (document: EntranceDocument, key: string, change: (page: EntrancePage) => EntrancePage) => ({
  ...document,
  pages: (document.pages ?? []).map(page => (page.key === key ? change(page) : page)),
});
/** Whether one more page fits in the entrance (the contract's forty). */
export const mayAddPage = (document: EntranceDocument) => (document.pages ?? []).length < ENTRANCE_PAGES_MAX;
/** Every place in the views the item may go, counted as the server counts them. */
const itemCount = (document: EntranceDocument) =>
  document.views.reduce((n, view) => n + view.sections.reduce((m, section) => m + section.items.length, 0), 0);
/**
 * A new page with no entries yet, and with it, where it is placed, its card in the section it was made from: one change,
 * so the page is never saved without the card the editor made it from.
 */
export function addPage(
  document: EntranceDocument,
  page: { key: string; slug: string; title: string; line?: string },
  place?: { section: string; itemKey: string; line?: string },
): EntranceDocument {
  const made: EntrancePage = {
    key: page.key,
    slug: page.slug.trim(),
    title: page.title.trim(),
    ...lineOf(page.line),
    blocks: [],
  };
  const placed: EntranceDocument = place
    ? {
        ...document,
        views: document.views.map(view => ({
          ...view,
          sections: view.sections.map(section =>
            section.key === place.section
              ? {
                  ...section,
                  items: [
                    ...section.items,
                    { kind: 'page', key: place.itemKey, page: page.key, ...lineOf(place.line) },
                  ],
                }
              : section,
          ),
        })),
      }
    : document;
  return { ...placed, pages: [...(document.pages ?? []), made] };
}
/** Why a new page cannot be made in this section, in the server's words, or undefined. */
export function addPageProblem(document: EntranceDocument, section: string): string | undefined {
  if (!mayAddPage(document)) return `En ingång rymmer högst ${ENTRANCE_PAGES_MAX} sidor.`;
  const found = document.views.flatMap(view => view.sections).find(s => s.key === section);
  if (!found) return 'Avsnittet finns inte längre.';
  if (found.items.length >= ENTRANCE_SECTION_ITEMS_MAX)
    return `Ett avsnitt rymmer högst ${ENTRANCE_SECTION_ITEMS_MAX} kort.`;
  if (itemCount(document) >= ENTRANCE_ITEMS_MAX) return `En ingång rymmer högst ${ENTRANCE_ITEMS_MAX} kort.`;
  return undefined;
}
/**
 * A page's title, the line under it and its address name, as written (the page holds what is typed; the draft is tidied
 * as it is saved, `tidyDocument`).
 */
export function changePage(
  document: EntranceDocument,
  key: string,
  fields: { title: string; line: string; slug: string },
): EntranceDocument {
  return mapPage(document, key, ({ line: _line, ...page }) => ({
    ...page,
    title: fields.title,
    ...(fields.line ? { line: fields.line } : {}),
    slug: fields.slug,
  }));
}
/** A field of a page or of an entry, and why it cannot be kept as it is, in the server's words. */
export interface FieldProblem {
  field: string;
  message: string;
}
/** What is wrong with a page's own fields, the browser's check before they are sent, in the server's words. */
export function pageProblem(
  document: EntranceDocument,
  key: string,
  fields: { title: string; slug: string },
): FieldProblem | undefined {
  if (!fields.title.trim()) return { field: 'title', message: 'Ge varje sida en rubrik.' };
  if (!isSlug(fields.slug.trim())) return { field: 'slug', message: SLUG_WORDS };
  if ((document.pages ?? []).some(page => page.key !== key && page.slug === fields.slug.trim()))
    return { field: 'slug', message: 'Två sidor i ingången har samma adress.' };
  return undefined;
}
/** What an address name may hold, as the entrance's own address says it. */
export const SLUG_WORDS = 'Små bokstäver a–z, siffror och bindestreck, och inget bindestreck först eller sist.';
/** Where the document points at a page: an item in a view's section, or a card on another page. */
export type Pointer = { kind: 'section'; key: string; view: string; section: string } | { kind: 'card'; page: string };
export function pointersTo(document: EntranceDocument, key: string): Pointer[] {
  const out: Pointer[] = [];
  for (const view of document.views)
    for (const section of view.sections)
      for (const item of section.items)
        if (item.kind === 'page' && item.page === key)
          out.push({ kind: 'section', key: item.key, view: view.name, section: section.heading });
  for (const page of document.pages ?? [])
    for (const entry of page.blocks)
      if (entry.kind === 'cards')
        for (const card of entry.cards)
          if ('item' in card && card.item.kind === 'page' && card.item.page === key)
            out.push({ kind: 'card', page: page.title });
  return out;
}
const list = new Intl.ListFormat('sv', { type: 'conjunction' });
/**
 * What a removal of the page takes with it, in words: "Kortet i Chef › Ny som chef tas bort med den." Empty when nothing
 * points at the page.
 */
export function pointerWords(pointers: readonly Pointer[]): string {
  if (!pointers.length) return 'Inget kort leder till den.';
  const places = pointers.map(p => (p.kind === 'section' ? `i ${p.view} › ${p.section}` : `på sidan ${p.page}`));
  return `${pointers.length === 1 ? 'Kortet' : `De ${pointers.length} korten`} som leder till den tas bort med den: ${list.format(places)}.`;
}
/**
 * The page gone, and with it every card that leads to it: its items in the views' sections, and the cards on other
 * pages, a group of cards left with none going too, as the contract holds no empty group.
 */
export function removePage(document: EntranceDocument, key: string): EntranceDocument {
  const leads = (item: EntranceItem) => item.kind === 'page' && item.page === key;
  return {
    ...document,
    views: document.views.map(view => ({
      ...view,
      sections: view.sections.map(section => ({ ...section, items: section.items.filter(item => !leads(item)) })),
    })),
    pages: (document.pages ?? [])
      .filter(page => page.key !== key)
      .map(page => ({
        ...page,
        blocks: page.blocks.flatMap((entry): EntrancePageEntry[] => {
          if (entry.kind !== 'cards') return [entry];
          const cards = entry.cards.filter(card => !('item' in card && leads(card.item)));
          return cards.length ? [{ ...entry, cards }] : [];
        }),
      })),
  };
}

// --- Entries -------------------------------------------------------------------------------------------------------

/** Every id the page holds, its parts', blocks' and everything inside them, which a new id must not repeat. */
export function idsOf(page: EntrancePage): Set<string> {
  const ids = new Set<string>();
  for (const entry of page.blocks) {
    ids.add(entry.id);
    switch (entry.kind) {
      case 'cards':
        for (const card of entry.cards) ids.add(card.id);
        break;
      case 'checklist':
        for (const group of entry.groups) {
          ids.add(group.id);
          for (const item of group.items) ids.add(item.id);
        }
        break;
      case 'chooser':
        for (const option of entry.options) ids.add(option.id);
        break;
      case 'questions':
        for (const question of entry.questions) {
          ids.add(question.id);
          for (const answer of question.answers) ids.add(answer.id);
        }
        for (const outcome of entry.outcomes) ids.add(outcome.id);
        break;
      case 'files':
        for (const file of entry.files) ids.add(file.id);
        break;
    }
  }
  return ids;
}
/**
 * A maker of new ids for a page: each one drawn by `drawKey` from `bytes`, unlike every id the page holds and every one
 * this maker has given, so the several ids of one new entry differ too.
 */
export function idMaker(page: EntrancePage, bytes: (count: number) => Uint8Array): (prefix: string) => string {
  const taken = idsOf(page);
  return prefix => {
    const id = drawKey(prefix, taken, bytes);
    taken.add(id);
    return id;
  };
}
/**
 * A new entry of a kind, filled with what the server takes (as the template's `defaultProps` fills a new block) so it is
 * drawn as the reader will see it and may be saved as it is: the editor writes over it in Properties.
 */
export function newEntry(kind: AddableKind, id: (prefix: string) => string): EntrancePageEntry {
  switch (kind) {
    case 'part':
      return { kind, id: id('part'), heading: 'Ny del', short: 'Ny del' };
    case 'text':
      return { kind, id: id('text'), text: 'Skriv texten här.' };
    case 'notice':
      return { kind, id: id('notice'), tone: 'info', title: 'Rubrik för notisen' };
    case 'cards':
      return { kind, id: id('cards'), cards: [{ id: id('card'), title: 'Nytt kort' }] };
    case 'comparison':
      return {
        kind,
        id: id('comparison'),
        columns: [
          { title: 'Gör så här', mark: 'good', text: '- Skriv en punkt' },
          { title: 'Undvik', mark: 'bad', text: '- Skriv en punkt' },
        ],
      };
    case 'checklist':
      return {
        kind,
        id: id('checklist'),
        groups: [{ id: id('group'), title: 'Ny grupp', items: [{ id: id('point'), label: 'Ny punkt' }] }],
      };
    case 'chooser':
      return {
        kind,
        id: id('chooser'),
        question: 'Vad gäller för dig?',
        options: [
          { id: id('option'), label: 'Första valet', text: 'Det här gäller för det första valet.' },
          { id: id('option'), label: 'Andra valet', text: 'Det här gäller för det andra valet.' },
        ],
      };
    case 'questions':
      return {
        kind,
        id: id('questions'),
        scoring: 'correct',
        questions: [
          {
            id: id('question'),
            text: 'Ny fråga',
            answers: [
              { id: id('answer'), label: 'Rätt svar', correct: true },
              { id: id('answer'), label: 'Fel svar' },
            ],
          },
        ],
        outcomes: [],
      };
    case 'copy':
      return { kind, id: id('copy'), text: 'Text att kopiera.' };
    case 'contact':
      return { kind, id: id('contact'), role: { kind: 'manager' } };
  }
}
/** Why one more entry cannot be added to the page, in the server's words, or undefined. */
export const addEntryProblem = (page: EntrancePage): string | undefined =>
  page.blocks.length >= ENTRANCE_PAGE_BLOCKS_MAX
    ? `En sida rymmer högst ${ENTRANCE_PAGE_BLOCKS_MAX} delar och block.`
    : undefined;
/** An entry added after the one named (`after`), or last when none is named or it is gone. */
export function addEntry(
  document: EntranceDocument,
  pageKey: string,
  entry: EntrancePageEntry,
  after?: string | null,
): EntranceDocument {
  return mapPage(document, pageKey, page => {
    const at = after ? page.blocks.findIndex(e => e.id === after) : -1;
    const blocks = [...page.blocks];
    blocks.splice(at < 0 ? blocks.length : at + 1, 0, entry);
    return { ...page, blocks };
  });
}
/** An entry written over by the one given, at its place. */
export const changeEntry = (
  document: EntranceDocument,
  pageKey: string,
  id: string,
  entry: EntrancePageEntry,
): EntranceDocument =>
  mapPage(document, pageKey, page => ({ ...page, blocks: page.blocks.map(e => (e.id === id ? entry : e)) }));
/** The entry gone. */
export const removeEntry = (document: EntranceDocument, pageKey: string, id: string): EntranceDocument =>
  mapPage(document, pageKey, page => ({ ...page, blocks: page.blocks.filter(e => e.id !== id) }));
/** The same list with one entry moved to `to`, counted in the list after the move; as it was when it cannot move. */
export function moveById<T extends { id: string }>(list: readonly T[], id: string, to: number): T[] {
  const from = list.findIndex(entry => entry.id === id);
  if (from < 0) return [...list];
  const place = Math.max(0, Math.min(list.length - 1, to));
  const next = list.filter(entry => entry.id !== id);
  next.splice(place, 0, list[from]!);
  return next;
}
/** An entry moved to `to` among the page's entries. */
export const moveEntry = (document: EntranceDocument, pageKey: string, id: string, to: number): EntranceDocument =>
  mapPage(document, pageKey, page => ({ ...page, blocks: moveById(page.blocks, id, to) }));

// --- What the editor reads -----------------------------------------------------------------------------------------

/** An entry's kind and place, as its card on the canvas and its row say it: "Notis, 4 av 9". */
export const placeWords = (entry: EntrancePageEntry, index: number, total: number) =>
  `${KIND_NAME[entry.kind]}, ${index + 1} av ${total}`;
/** The first words of a Markdown text, without its marks, for a row's line. */
export function firstWords(markdown: string, max = 60): string {
  const line =
    markdown
      .split('\n')
      .map(l =>
        l
          .replace(/^\s*(#+|[-*+>]|\d+[.)])\s*/, '')
          .replace(/[*_`~]|\[|\]\([^)]*\)/g, '')
          .trim(),
      )
      .find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/**
 * What a contact block's role is, in words where the person would stand: "Läsarens chef", or the position's name from
 * the directory ("Kommunikatör, närmast läsaren"); the code where the directory does not name it.
 */
export function roleWords(role: EntranceContactRole, positions: Readonly<Record<string, string>>): string {
  if (role.kind === 'manager') return 'Läsarens chef';
  return `${positions[role.code] ?? role.code}, närmast läsaren`;
}
/** What an entry holds in a few words, for its row in "Sidans block" (board 17b) and after its place on the canvas. */
export function entrySummary(entry: EntrancePageEntry, positions: Readonly<Record<string, string>> = {}): string {
  switch (entry.kind) {
    case 'part':
      return entry.heading;
    case 'text':
      return firstWords(entry.text);
    case 'notice':
      return entry.title;
    case 'cards':
      return counted(entry.cards.length, 'kort', 'kort');
    case 'comparison':
      return `${entry.columns[0]?.title ?? ''} och ${entry.columns[1]?.title ?? ''}`;
    case 'checklist': {
      const items = entry.groups.reduce((n, group) => n + group.items.length, 0);
      return `${counted(entry.groups.length, 'grupp', 'grupper')}, ${counted(items, 'punkt', 'punkter')}`;
    }
    case 'chooser':
      return entry.question;
    case 'questions':
      return entry.title || counted(entry.questions.length, 'fråga', 'frågor');
    case 'copy':
      return entry.title || firstWords(entry.text);
    case 'files':
      return counted(entry.files.length, 'fil', 'filer');
    case 'contact':
      return roleWords(entry.role, positions);
    case 'assistant':
      return entry.assistant;
  }
}

// --- The browser's check, in the server's words --------------------------------------------------------------------

const empty = (value: string | undefined) => !value || !value.trim();
/**
 * What is wrong with an entry before it is sent, in the server's own words, and the field it is about: what is required
 * and empty, and the rules of questions with an outcome (one right answer, a range that runs the right way, an outcome to
 * lead to). The Markdown rule is the server's alone, by its spelling: its refusal is placed on the field that changed.
 * A field is named by its path in the entry, its rows by their ids: `cards.<id>.title`, `questions.<id>.answers`.
 */
export function entryProblem(entry: EntrancePageEntry): FieldProblem | undefined {
  switch (entry.kind) {
    case 'part':
      if (empty(entry.heading)) return { field: 'heading', message: PART };
      return empty(entry.short) ? { field: 'short', message: PART } : undefined;
    case 'text':
      return empty(entry.text) ? { field: 'text', message: 'En text på en sida är tom.' } : undefined;
    case 'notice':
      return empty(entry.title) ? { field: 'title', message: 'Ge varje notis en rubrik.' } : undefined;
    case 'cards':
      for (const card of entry.cards) {
        if (!('item' in card)) {
          if (empty(card.title)) return { field: `cards.${card.id}.title`, message: 'Ge varje kort en rubrik.' };
          continue;
        }
        if (card.item.kind !== 'link') continue;
        if (empty(card.item.name)) return { field: `cards.${card.id}.name`, message: 'Ge varje länk ett namn.' };
        if (!isAddress(card.item.address)) return { field: `cards.${card.id}.address`, message: ADDRESS_WORDS };
      }
      return undefined;
    case 'comparison':
      for (const [i, column] of entry.columns.entries()) {
        if (empty(column.title)) return { field: `columns.${i}.title`, message: COLUMNS };
        if (empty(column.text)) return { field: `columns.${i}.text`, message: COLUMNS };
      }
      return undefined;
    case 'checklist':
      for (const group of entry.groups) {
        if (empty(group.title))
          return { field: `groups.${group.id}.title`, message: 'Ge varje grupp i en checklista en rubrik.' };
        for (const item of group.items)
          if (empty(item.label))
            return {
              field: `groups.${group.id}.items.${item.id}.label`,
              message: 'Skriv varje punkt i en checklista.',
            };
      }
      return undefined;
    case 'chooser':
      if (empty(entry.question)) return { field: 'question', message: 'Skriv vad läsaren väljer.' };
      for (const option of entry.options) {
        if (empty(option.label)) return { field: `options.${option.id}.label`, message: CHOICE };
        if (empty(option.text)) return { field: `options.${option.id}.text`, message: CHOICE };
      }
      return undefined;
    case 'questions':
      return questionsProblem(entry);
    case 'copy':
      return empty(entry.text) ? { field: 'text', message: 'En text att kopiera är tom.' } : undefined;
    case 'contact':
      return entry.role.kind === 'position' && empty(entry.role.code)
        ? { field: 'role', message: 'Välj en befattning.' }
        : undefined;
    case 'files':
      return {
        field: 'kind',
        message: 'Filer kan inte läggas på en sida ännu: var filer och bilder ska sparas är inte bestämt.',
      };
    case 'assistant':
      return {
        field: 'kind',
        message:
          'En assistent kan inte läggas på en sida ännu: om en sidas text får ges till en assistent är inte bestämt.',
      };
  }
}
const PART = 'Ge varje del av en sida en rubrik och ett kort namn.';
const COLUMNS = 'Ge båda kolumnerna en rubrik och en text.';
const CHOICE = 'Ge varje val ett namn och en text.';
/** What an address outside Clew must be, as the link dialog on Innehåll says it. */
/**
 * What in a whole draft (as it is saved, `tidyDocument`) the server would refuse that the editor wrote: the entrance's
 * own (`draftProblems`), then each guidance page's own fields and entries, each with the field it stands at and the
 * server's words. Checked before "Spara ändringar" sends anything, so the refusal stands where it is to be put right,
 * on whichever page of the entrance draws that field.
 */
export function documentProblems(document: EntranceDocument): Array<{ at: ProblemAt; message: string }> {
  const problems = draftProblems(document);
  for (const page of document.pages ?? []) {
    const own = pageProblem(document, page.key, page);
    if (own) problems.push({ at: { kind: 'page', key: page.key, field: own.field }, message: own.message });
    for (const entry of page.blocks) {
      const found = entryProblem(entry);
      if (found)
        problems.push({
          at: { kind: 'entry', page: page.key, id: entry.id, field: found.field },
          message: found.message,
        });
    }
  }
  return problems;
}
export const ADDRESS_WORDS = 'Skriv en adress som börjar med http:// eller https://.';
/** The words of the rule every question of a test is held to. */
export const ONE_RIGHT = 'Varje fråga i ett test har ett enda rätt svar.';
function questionsProblem(entry: Entry<'questions'>): FieldProblem | undefined {
  const outcomes = new Set<string>();
  for (const outcome of entry.outcomes) {
    if (empty(outcome.title)) return { field: `outcomes.${outcome.id}.title`, message: 'Ge varje utfall en rubrik.' };
    if (outcome.min !== undefined && outcome.max !== undefined && outcome.min > outcome.max)
      return {
        field: `outcomes.${outcome.id}.max`,
        message: 'Ett utfall gäller från ett värde som är högre än det det gäller till.',
      };
    outcomes.add(outcome.id);
  }
  if (entry.scoring === 'points' && !outcomes.size)
    return { field: 'outcomes', message: 'Frågor med poäng behöver minst ett utfall.' };
  for (const question of entry.questions) {
    if (empty(question.text)) return { field: `questions.${question.id}.text`, message: 'Skriv varje fråga.' };
    for (const answer of question.answers) {
      if (empty(answer.label))
        return { field: `questions.${question.id}.answers.${answer.id}.label`, message: 'Skriv varje svar.' };
      if (entry.scoring === 'correct' && (answer.points !== undefined || answer.outcome))
        return {
          field: `questions.${question.id}.answers.${answer.id}.points`,
          message: 'Ett test har rätta svar, inte poäng eller egna utfall.',
        };
      if (entry.scoring === 'points' && answer.correct)
        return { field: `questions.${question.id}.answers`, message: 'Frågor med poäng har inga rätta svar.' };
      if (answer.outcome && !outcomes.has(answer.outcome))
        return {
          field: `questions.${question.id}.answers.${answer.id}.outcome`,
          message: 'Ett svar leder till ett utfall som inte finns.',
        };
    }
    if (entry.scoring === 'correct' && question.answers.filter(answer => answer.correct).length !== 1)
      return { field: `questions.${question.id}.answers`, message: ONE_RIGHT };
  }
  return outcomesProblem(entry);
}
/** Whether an outcome has a range: a least or a greatest value. */
const ranged = (outcome: Outcome) => outcome.min !== undefined || outcome.max !== undefined;
/** Two ranges share a value; a side left out reaches as far as there are values. */
const overlaps = (a: Outcome, b: Outcome) =>
  (a.min ?? -Infinity) <= (b.max ?? Infinity) && (b.min ?? -Infinity) <= (a.max ?? Infinity);
/**
 * The server's rule for the outcomes (`ENTRANCE_QUESTIONS_RULES`), in its words and order, so a change it would refuse is
 * not sent: no two ranges share a result; every outcome is reached, by a range some result falls in or, with points, by
 * an answer that leads to it; and with points every result the answers can give falls in a range. A test may have no
 * outcome, and its outcomes need not hold every number right.
 */
function outcomesProblem(entry: Entry<'questions'>): FieldProblem | undefined {
  const withRange = entry.outcomes.filter(ranged);
  for (let i = 0; i < withRange.length; i++)
    for (let j = i + 1; j < withRange.length; j++)
      if (overlaps(withRange[i]!, withRange[j]!))
        return {
          field: `outcomes.${withRange[j]!.id}.min`,
          message: 'Två utfall gäller för samma resultat. Låt varje resultat höra till ett utfall.',
        };
  const results = reachableValues(entry);
  const named = new Set(entry.questions.flatMap(q => q.answers.flatMap(a => (a.outcome ? [a.outcome] : []))));
  for (const outcome of entry.outcomes) {
    if (!ranged(outcome) && !named.has(outcome.id))
      return {
        field: `outcomes.${outcome.id}.min`,
        message:
          entry.scoring === 'correct'
            ? 'Ett utfall i ett test nås aldrig: ge det ett lägsta eller högsta antal rätt.'
            : 'Ett utfall nås aldrig: ge det ett lägsta eller högsta värde, eller låt ett svar leda till det.',
      };
    if (ranged(outcome) && !named.has(outcome.id) && !results.some(value => holds(outcome, value)))
      return {
        field: `outcomes.${outcome.id}.min`,
        message: 'Ett utfall gäller bara för resultat som svaren aldrig kan ge.',
      };
  }
  if (entry.scoring === 'points') {
    const uncovered = results.find(value => !withRange.some(o => holds(o, value)));
    if (uncovered !== undefined)
      return {
        field: 'outcomes',
        message: `Svaren kan ge ${uncovered} poäng, och inget utfall gäller för det. Låt utfallen täcka varje summa, eller låt ett svar leda till ett utfall.`,
      };
  }
  return undefined;
}
/**
 * Questions changed to another way of scoring, with what the other way does not hold taken away (as the server refuses
 * it): to a test, the points and the answers' own outcomes go and each question's first answer is right where none is;
 * to points, the right answers go, and where there is no outcome one is added whose range holds every sum the answers
 * can come to, so the questions always end in an outcome.
 */
export function withScoring(
  entry: Entry<'questions'>,
  scoring: 'correct' | 'points',
  id: (prefix: string) => string,
): Entry<'questions'> {
  if (scoring === entry.scoring) return entry;
  if (scoring === 'correct')
    return {
      ...entry,
      scoring,
      outcomes: entry.outcomes,
      questions: entry.questions.map(question => {
        const right = question.answers.findIndex(answer => answer.correct);
        return {
          ...question,
          answers: question.answers.map(({ points: _p, outcome: _o, correct: _c, ...answer }, i) =>
            i === (right < 0 ? 0 : right) ? { ...answer, correct: true } : answer,
          ),
        };
      }),
    };
  const pointed: Entry<'questions'> = {
    ...entry,
    scoring,
    questions: entry.questions.map(question => ({
      ...question,
      answers: question.answers.map(({ correct: _c, ...answer }) => answer),
    })),
  };
  if (entry.outcomes.length) return pointed;
  const values = reachableValues(pointed);
  return {
    ...pointed,
    outcomes: [
      {
        id: id('outcome'),
        title: 'Resultat',
        ...(values.length ? { min: values[0]!, max: values[values.length - 1]! } : {}),
      },
    ],
  };
}

type Outcome = Entry<'questions'>['outcomes'][number];
/** Whether an outcome's range holds a value, by the reader's rule: an outcome with no range holds none. */
const holds = (outcome: Outcome, value: number) =>
  (outcome.min !== undefined || outcome.max !== undefined) &&
  (outcome.min === undefined || value >= outcome.min) &&
  (outcome.max === undefined || value <= outcome.max);
/**
 * Every value a reader's answers can come to, which an outcome is looked up by, from the least to the greatest: for a
 * test the number of right answers (0 to every question), for points every sum of one answer a question, counted only
 * over the answers that lead to no outcome of their own (an answer that does decides the outcome, whatever the sum).
 */
export function reachableValues(entry: Entry<'questions'>): number[] {
  if (entry.scoring === 'correct') return Array.from({ length: entry.questions.length + 1 }, (_, i) => i);
  let sums = new Set([0]);
  for (const question of entry.questions) {
    const points = [...new Set(question.answers.filter(a => !a.outcome).map(a => a.points ?? 0))];
    const next = new Set<number>();
    for (const sum of sums) for (const p of points) next.add(sum + p);
    sums = next;
  }
  return [...sums].sort((a, b) => a - b);
}
/**
 * Which values the answers can come to that no outcome holds, as runs of what can be reached ([from, to]), which
 * outcomes no answer can reach, by the reader's rule (the first outcome in order whose range holds the value; an answer
 * that names an outcome reaches it), and which two outcomes' ranges share a value. A test's page says the number right
 * whatever happens, so for a test no value is missing.
 */
export function outcomeReach(entry: Entry<'questions'>): {
  open: Array<[number, number]>;
  unreached: Outcome[];
  shared: Array<[Outcome, Outcome]>;
} {
  const values = reachableValues(entry);
  const reached = new Set<string>();
  const open: Array<[number, number]> = [];
  let run: [number, number] | null = null;
  for (const value of values) {
    const outcome = entry.outcomes.find(o => holds(o, value));
    if (outcome) {
      reached.add(outcome.id);
      run = null;
    } else if (run) run[1] = value;
    else open.push((run = [value, value]));
  }
  if (entry.scoring === 'points')
    for (const question of entry.questions)
      for (const answer of question.answers) if (answer.outcome) reached.add(answer.outcome);
  const withRange = entry.outcomes.filter(ranged);
  const shared: Array<[Outcome, Outcome]> = [];
  for (let i = 0; i < withRange.length; i++)
    for (let j = i + 1; j < withRange.length; j++)
      if (overlaps(withRange[i]!, withRange[j]!)) shared.push([withRange[i]!, withRange[j]!]);
  // A test's page says the number right whatever happens, so its outcomes need not hold every number.
  return {
    open: entry.scoring === 'correct' ? [] : open,
    unreached: entry.outcomes.filter(o => !reached.has(o.id)),
    shared,
  };
}
/**
 * A new outcome, placed where an outcome is missing: its range the first result the answers can give that no outcome
 * holds, so it is reached and shares no result; with every result held, no range, which the check then names.
 */
export function newOutcome(entry: Entry<'questions'>, id: (prefix: string) => string): Outcome {
  const free = reachableValues(entry).find(value => !entry.outcomes.some(o => ranged(o) && holds(o, value)));
  return { id: id('outcome'), title: 'Nytt utfall', ...(free === undefined ? {} : { min: free, max: free }) };
}
/**
 * What the editor is told of questions' outcomes before they are saved, in their words: the sums (or numbers right)
 * that lead to no outcome, and each outcome that no answer can reach. Empty when every answer ends in an outcome.
 */
export function outcomeReachWords(entry: Entry<'questions'>): string[] {
  const { open, unreached, shared } = outcomeReach(entry);
  const what = entry.scoring === 'correct' ? 'antalet rätt' : 'summan';
  const span = ([from, to]: [number, number]) => (from === to ? `${from}` : `${from} till ${to}`);
  const either = new Intl.ListFormat('sv', { type: 'disjunction' });
  const named = (o: Outcome) => o.title || `${entry.outcomes.indexOf(o) + 1}`;
  return [
    ...shared.map(([a, b]) => `Utfallen ${named(a)} och ${named(b)} gäller för samma ${what}.`),
    ...(open.length ? [`Inget utfall gäller när ${what} är ${either.format(open.map(span))}.`] : []),
    ...unreached.map(
      (o, i) =>
        `Utfallet ${o.title || `${i + 1}`} nås aldrig: ${
          entry.scoring === 'correct' ? 'inget antal rätt' : 'ingen summa'
        } hamnar i det${entry.scoring === 'points' ? ', och inget svar leder dit' : ''}.`,
    ),
  ];
}

// --- The page as its reader will get it ----------------------------------------------------------------------------

/** One entry as the canvas draws it: what the reader would be given, or null for nothing, and what the editor is told. */
export interface PreviewEntry {
  id: string;
  read: EntranceReadBlock | null;
  marks: string[];
}
/** What the preview needs beside the document: the entrance's address name, the draft's checks and the directory's positions. */
export interface PreviewContext {
  entrance: string;
  checks: Readonly<Record<string, EntranceItemCheck>>;
  positions: Readonly<Record<string, string>>;
  /**
   * Where a card to another page of the entrance leads, by that page's address name: by default the reader's page; the
   * editor's preview leads to the page's editor, since a draft page has no reader's page yet.
   */
  pagePath?: (slug: string) => string;
  /** What the connected systems offer the editor: what names a card added from them until its draft is saved. */
  offers?: readonly EntranceOffer[] | undefined;
}
type CardItem = Extract<EntrancePageCard, { item: unknown }>['item'];
/**
 * The name a card that leads somewhere is drawn by: the source's, the link's own, the page's title, the offer's it was
 * added from while its draft is not saved (and has no check yet), or what it points at.
 */
export function cardName(
  document: EntranceDocument,
  item: CardItem,
  check: EntranceItemCheck | undefined,
  offers?: readonly EntranceOffer[],
): string {
  switch (item.kind) {
    case 'link':
      return item.name;
    case 'page':
      return pageByKey(document, item.page)?.title ?? item.page;
    case 'view':
    case 'action':
      return check?.name ?? offers?.find(o => o.ref === entranceItemRef(item))?.name ?? item.capability;
  }
}
/** A card that leads somewhere as the reader's page gets it, resolved from the draft and the editor's check. */
function readCard(
  document: EntranceDocument,
  context: PreviewContext,
  card: Extract<EntrancePageCard, { item: unknown }>,
  order: number,
  check: EntranceItemCheck | undefined,
): EntranceReadPageCard {
  const item = card.item;
  const name = cardName(document, item, check, context.offers);
  const line = lineOf(item.line);
  // What the card points at, as the reader's read gives every item it resolves.
  const ref = entranceItemRef(item);
  switch (item.kind) {
    case 'view':
      return {
        id: card.id,
        item: {
          kind: 'view',
          key: item.key,
          ref,
          order,
          capability: item.capability,
          name,
          connector: item.capability.split('.')[0] ?? item.capability,
          source: check?.source ?? '',
          ...line,
          path: `/tools/${item.capability}`,
        },
      };
    case 'action':
      return {
        id: card.id,
        item: {
          kind: 'action',
          key: item.key,
          ref,
          order,
          capability: item.capability,
          name,
          connector: item.capability.split('.')[0] ?? item.capability,
          source: check?.source ?? '',
          ...line,
        },
      };
    case 'link':
      return { id: card.id, item: { kind: 'link', key: item.key, ref, order, address: item.address, name, ...line } };
    case 'page': {
      const page = pageByKey(document, item.page);
      const slug = page?.slug ?? item.page;
      return {
        id: card.id,
        item: {
          kind: 'page',
          key: item.key,
          ref,
          order,
          page: item.page,
          slug,
          name,
          ...line,
          path: context.pagePath ? context.pagePath(slug) : `/entrances/${context.entrance}/${slug}`,
        },
      };
    }
  }
}
/**
 * The page's entries as the reader's page would get them (`EntrancePageReading['blocks']`), for the editor's canvas to
 * draw with the reader's own components, each with what the editor is told of it. A card that leads somewhere takes its
 * name from the draft's check (`items[key]`); one that does not resolve for the editor, or that no reader of the
 * entrance would be offered, is drawn and said so, since others may still get it; a group none of whose cards a reader
 * would get is said not to be shown. A contact person stands as the role in words where a person would stand. A part
 * says its short name in the page's own menu. Files and an assistant, never in a draft, are drawn as nothing and said.
 */
export function draftPreview(document: EntranceDocument, page: EntrancePage, context: PreviewContext): PreviewEntry[] {
  return page.blocks.map((entry): PreviewEntry => {
    switch (entry.kind) {
      case 'part':
        return { id: entry.id, read: entry, marks: [`I sidans meny: ${entry.short}`] };
      case 'cards': {
        const marks: string[] = [];
        // Of the cards, how many a reader may get, and how many the editor cannot tell of (they do not resolve for them).
        let reach = 0;
        let unknown = 0;
        const cards = entry.cards.map((card, order): EntranceReadPageCard => {
          if (!('item' in card)) {
            reach++;
            return card;
          }
          const check = context.checks[card.item.key];
          const name = cardName(document, card.item, check, context.offers);
          if (card.item.kind === 'page' && !pageByKey(document, card.item.page))
            marks.push(`Kortet ${name} leder till en sida som inte finns.`);
          else if (check?.resolves === false && card.item.kind !== 'link' && card.item.kind !== 'page') {
            marks.push(`Kortet ${name} visas inte för dig.`);
            unknown++;
          } else if (check?.nobody) marks.push(`Kortet ${name} erbjuds ingen av ingångens läsare.`);
          else reach++;
          return readCard(document, context, card, order, check);
        });
        if (!reach)
          marks.unshift(
            unknown
              ? 'Visas inte för dig: inget av korten leder till något du får använda.'
              : 'Visas inte för läsarna: inget av korten leder till något de får använda.',
          );
        return {
          id: entry.id,
          read: { kind: 'cards', id: entry.id, ...(entry.layout ? { layout: entry.layout } : {}), cards },
          marks,
        };
      }
      case 'contact':
        return {
          id: entry.id,
          read: {
            kind: 'contact',
            id: entry.id,
            ...lineOf(entry.line),
            person: { name: roleWords(entry.role, context.positions) },
          },
          marks: ['Läsaren ser den som har rollen närmast sig. Om ingen har rollen visas inte blocket.'],
        };
      case 'files':
      case 'assistant':
        return {
          id: entry.id,
          read: null,
          marks: [`Visas inte för läsarna: ${KIND_NAME[entry.kind].toLowerCase()} kan inte läggas på en sida ännu.`],
        };
      default:
        return { id: entry.id, read: entry, marks: [] };
    }
  });
}
