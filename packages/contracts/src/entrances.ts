import { Type, type Static, type TSchema } from 'typebox';
import { AreaFigureSchema, ConnectorAudienceSchema } from './index';
import { HandoverAssistantSchema } from './handover';
import { TOOL_REF_MAX, ToolRefSchema } from './tools';

/**
 * Audience entrances ("ingångar", D165): a page per profession or task that gathers what that group needs from every
 * connected system, kept by its department. One document per entrance, held twice, as a draft its editors change and
 * as the published one its readers get; this file is that document's contract and the shapes of what is read and
 * written about it.
 *
 * An entrance has views, each naming the audience it opens first for; a view has sections with headings; a section
 * has items in order. The kinds of item are a closed list (`ENTRANCE_ITEM_KINDS`); a new kind is a numbered decision
 * (D165 item 3). An item stores what it points at and nothing of it: the name is the source's, read when the entrance
 * is, and the line under it is the editor's (a link has no source, so it stores its name too). An item that resolves to
 * nothing for a reader is not drawn, and placing a thing gives nobody access to it.
 *
 * Its own path in the package (`@clew/contracts/entrances`), since it builds on the audience and figure schemas of the
 * index and the index cannot import it back without a cycle.
 */
const object = <T extends Record<string, TSchema>>(properties: T, description?: string) =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });

/**
 * The kinds of item an entrance holds (D165 items 2 and 10): those of connected systems, a link, since step 2 a guidance
 * page of the entrance's own, and since step 3 a tool (D175, D166).
 */
export const ENTRANCE_ITEM_KINDS = ['view', 'figure', 'assistant', 'action', 'link', 'page', 'tool'] as const;
export type EntranceItemKind = (typeof ENTRANCE_ITEM_KINDS)[number];

export const ENTRANCE_SLUG_MAX = 60;
export const ENTRANCE_NAME_MAX = 80;
export const ENTRANCE_LINE_MAX = 200;
export const ENTRANCE_VIEW_NAME_MAX = 40;
export const ENTRANCE_HEADING_MAX = 120;
export const ENTRANCE_LINK_NAME_MAX = 120;
export const ENTRANCE_ADDRESS_MAX = 2000;
export const ENTRANCE_VIEWS_MAX = 6;
/** Sections in one view. */
export const ENTRANCE_SECTIONS_MAX = 20;
/** Items in one section. */
export const ENTRANCE_SECTION_ITEMS_MAX = 40;
/** Items in the whole document, every view counted. */
export const ENTRANCE_ITEMS_MAX = 200;
/** Figures one view shows, as Hem shows at most four (D54, D126). */
export const ENTRANCE_VIEW_FIGURES_MAX = 4;
/**
 * The largest document, in characters of its JSON as it is kept (`JSON.stringify` of the trimmed document), guidance
 * pages included. The communication department's guide, twenty-five pages of mostly text, lists, checklists and
 * choosers, is estimated at about 450 000 characters with its entrance; this is four times that, and a draft is held
 * twice (draft and published) in one row.
 */
export const ENTRANCE_DOCUMENT_MAX = 2_000_000;
/** The longest body a change of the draft, or a document taken in, may be: the largest document with room for escapes. */
export const ENTRANCE_BODY_MAX = 3_000_000;
/** Guidance pages in one entrance. The communication guide has twenty-five. */
export const ENTRANCE_PAGES_MAX = 40;
/** Entries of one page: its parts and its blocks. The fullest page of the guide has about forty. */
export const ENTRANCE_PAGE_BLOCKS_MAX = 80;
/** Cards in pages that point at something (`EntrancePageCard` with `item`), every page counted. */
export const ENTRANCE_PAGE_REFERENCES_MAX = 200;
export const ENTRANCE_PAGE_TITLE_MAX = 120;
/** The short name of a part in the page's own menu (the guide review, section 5; board 17b). */
export const ENTRANCE_PART_SHORT_MAX = 24;
/** The longest Markdown of a text block. */
export const ENTRANCE_TEXT_MAX = 12_000;
/** The longest Markdown of any other block's text: a notice's, a card's, a column's, a choice's, an explanation's. */
export const ENTRANCE_BLOCK_TEXT_MAX = 4000;
/** The longest title or label inside a block. */
export const ENTRANCE_BLOCK_TITLE_MAX = 200;
/** The longest text to copy. */
export const ENTRANCE_COPY_MAX = 4000;
export const ENTRANCE_CARDS_MAX = 24;
/** The figure a card may show, a value and its unit drawn large: "70 %", "3 av 4". */
export const ENTRANCE_CARD_FIGURE_MAX = 24;
export const ENTRANCE_CHECKLIST_GROUPS_MAX = 12;
export const ENTRANCE_CHECKLIST_ITEMS_MAX = 40;
export const ENTRANCE_CHOICES_MAX = 20;
export const ENTRANCE_QUESTIONS_MAX = 30;
export const ENTRANCE_ANSWERS_MAX = 8;
export const ENTRANCE_OUTCOMES_MAX = 10;
export const ENTRANCE_FILES_MAX = 40;

const key = Type.String({
  minLength: 1,
  maxLength: 40,
  pattern: '^[a-z0-9][a-z0-9-]*$',
  description:
    'Chosen by the page that writes the document, unique in it across views, sections and items: what a view is opened by (`?view=`), a figure read by, and what the page keeps focus by when something moves. Never shown.',
});
/** The entrance's address name: its page is `/entrances/<slug>`. Set when it is made. */
export const EntranceSlugSchema = Type.String({
  minLength: 1,
  maxLength: ENTRANCE_SLUG_MAX,
  pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
});
const capability = Type.String({ minLength: 3, maxLength: 120, pattern: '^[a-z][a-z0-9-]*\\.[a-zA-Z][a-zA-Z0-9]*$' });
const connector = Type.String({ minLength: 1, maxLength: 60, pattern: '^[a-z][a-z0-9-]*$' });
const area = Type.String({ minLength: 1, maxLength: 80 });
const assistantId = HandoverAssistantSchema.properties.id;
/**
 * A tool, `<connector>:<ref>` (D166): the connector that has it and the source's own key for it, as an assistant's id is
 * formed. The connector's id holds no `:`, so the id is split at the first one; the ref is opaque and may hold more.
 */
const toolId = Type.String({
  minLength: 3,
  maxLength: 61 + TOOL_REF_MAX,
  pattern: '^[a-z][a-z0-9-]*:[A-Za-z0-9][A-Za-z0-9._:-]*$',
  description: "`<connector>:<ref>`: the connector that has the tool and the tool's `ref` in its source.",
});
/** Swedish text an editor writes. Trimmed when saved; an optional one left empty is not kept. */
const text = (maxLength: number, description: string) => Type.String({ maxLength, description });
const line = Type.Optional(
  text(
    ENTRANCE_LINE_MAX,
    "Swedish. The editor's line under the name. Filled first with what the source declares about the thing; the editor's from then on.",
  ),
);
const address = Type.String({
  minLength: 1,
  maxLength: ENTRANCE_ADDRESS_MAX,
  pattern: '^https?://[^\\s]+$',
  description: 'An address outside Clew, opened in a new tab as every link out.',
});

export const EntranceViewItemSchema = object(
  { kind: Type.Literal('view'), key, capability, line },
  'A read with a view that opens without input, by its capability name. Opens on its own page, with the entrance as the way back.',
);
export const EntranceFigureItemSchema = object(
  { kind: Type.Literal('figure'), key, connector, area, line },
  "An area's figure (D54), by connector and area. Drawn as a tile with its value, read after the page's first answer.",
);
export const EntranceAssistantItemSchema = object(
  { kind: Type.Literal('assistant'), key, id: assistantId, line },
  "Another system's assistant, `<connector>:<ref>` as the assistants profile names it. Its card appears when the source says the reader may ask it.",
);
export const EntranceActionItemSchema = object(
  { kind: Type.Literal('action'), key, capability, line },
  'A propose or an execute that stands by itself, about nobody, by its capability name. Started through the action dialog.',
);
export const EntranceToolItemSchema = object(
  { kind: Type.Literal('tool'), key, id: toolId, line },
  "A tool of a connected system (D175, D166), `<connector>:<ref>`. Its card appears when the source answers its declaration for the reader, as one they may run; it opens on the tool's page.",
);
export const EntranceLinkItemSchema = object(
  {
    kind: Type.Literal('link'),
    key,
    address,
    name: text(ENTRANCE_LINK_NAME_MAX, 'Swedish. What the link is called: a link has no source to name it.'),
    line,
  },
  'An address outside Clew. The only item that stores its own name.',
);
export const EntrancePageItemSchema = object(
  {
    kind: Type.Literal('page'),
    key,
    page: { ...key, description: "The `key` of a guidance page of the same document. Named by the page's title." },
    line,
  },
  "A guidance page of the entrance's own (D165 item 8). Resolves for every reader of the entrance while the page is in the published document.",
);
/** One item of a section: a closed union by `kind` (D165 item 2). */
export const EntranceItemSchema = Type.Union([
  EntranceViewItemSchema,
  EntranceFigureItemSchema,
  EntranceAssistantItemSchema,
  EntranceActionItemSchema,
  EntranceLinkItemSchema,
  EntrancePageItemSchema,
  EntranceToolItemSchema,
]);
export type EntranceItem = Static<typeof EntranceItemSchema>;
export const EntranceSectionSchema = object({
  key,
  heading: text(ENTRANCE_HEADING_MAX, 'Swedish. The heading the section is drawn under.'),
  line: Type.Optional(text(ENTRANCE_LINE_MAX, 'Swedish. The line under the heading.')),
  items: Type.Array(EntranceItemSchema, { maxItems: ENTRANCE_SECTION_ITEMS_MAX }),
});
export type EntranceSection = Static<typeof EntranceSectionSchema>;
export const EntranceViewSchema = object({
  key,
  name: text(ENTRANCE_VIEW_NAME_MAX, 'Swedish. The view\'s name in the page\'s "Visa som" control.'),
  opensFirstFor: {
    ...ConnectorAudienceSchema,
    description:
      'Whom the view opens first for, tested by the one rule for audiences (D160). Of the views whose audience names people, the first in order the reader is in opens; otherwise the first view for everyone; otherwise the first view. Anyone who may read the entrance may look at every view.',
  },
  sections: Type.Array(EntranceSectionSchema, { maxItems: ENTRANCE_SECTIONS_MAX }),
});
export type EntranceView = Static<typeof EntranceViewSchema>;

// --- Guidance pages (D165 items 3 and 8; the system design, section 16) ---------------------------------------------

/**
 * The kinds of block a guidance page is made of (D165 item 3): the eleven the communication department's guide was found
 * to need, page by page (the review of 2026-12-01). A new kind is a numbered decision. A figure, steps and a fold-out
 * are options of a block, not kinds: a card may show a figure, and a group of cards may be drawn as steps or as
 * fold-outs. A page's division into parts (`part`) is no block: it is the page's own menu, drawn by the page frame.
 */
export const ENTRANCE_BLOCK_KINDS = [
  'text',
  'notice',
  'cards',
  'comparison',
  'checklist',
  'chooser',
  'questions',
  'copy',
  'files',
  'contact',
  'assistant',
] as const;
export type EntranceBlockKind = (typeof ENTRANCE_BLOCK_KINDS)[number];
/**
 * Kinds of block the format holds and no draft may use yet, each for a question not settled (D165, "Not established"):
 * where a file or a picture is kept, and whether a published page's text may be given to an assistant.
 */
export const ENTRANCE_BLOCKS_NOT_YET: readonly EntranceBlockKind[] = ['files', 'assistant'];
/** The deepest a text's tree may be: quotations, lists and emphasis inside each other, counted from its root. */
export const ENTRANCE_MARKDOWN_DEPTH_MAX = 32;
/** The most of each bracket, `[` and `]`, a text may hold: links are made of them. */
export const ENTRANCE_MARKDOWN_BRACKETS_MAX = 200;
/**
 * The most runs of `*`, of `_` and of `~` a text may hold, counted together: emphasis, strong emphasis and strikethrough
 * are made of them. A run with white space or the line's end on both sides (a list's marker, a rule) is not counted.
 */
export const ENTRANCE_MARKDOWN_EMPHASES_MAX = 400;
/** The most lines a text may have of nothing but `=` or nothing but `-`, in a quotation or a list as well. */
export const ENTRANCE_MARKDOWN_UNDERLINES_MAX = 20;
/**
 * The deepest a text's lines may nest and the text still be left unparsed when nothing else in it needs the parser:
 * with no mark of emphasis, link or HTML, its tree is at most two levels a container (a list and its item) and five
 * more (a table, its row, a cell, an autolink and its text), which stays within `ENTRANCE_MARKDOWN_DEPTH_MAX`.
 */
export const ENTRANCE_MARKDOWN_UNPARSED_DEPTH_MAX = Math.floor((ENTRANCE_MARKDOWN_DEPTH_MAX - 5) / 2);
/**
 * The most characters, and the most lines, that the texts of one document the server must parse may hold together:
 * what holds a save, an import or a publish to well under a second however the texts are written, since the parser's
 * work per character and per line differs some twentyfold between plain prose and a long list of short items.
 */
export const ENTRANCE_MARKDOWN_PARSED_MAX = 150_000;
export const ENTRANCE_MARKDOWN_PARSED_LINES_MAX = 5_000;
/**
 * The Markdown rule (D165 item 3), as the schema says it and the server holds every text to when a draft is saved:
 * the text is parsed as CommonMark with the extensions of GitHub's that the page draws (tables, strikethrough, autolinks,
 * task lists; not footnotes) and the tree it parses to is judged, however a thing in it was written. The counts bound
 * what a text costs to parse: the parser's work grows with each of them times the text's length.
 */
export const ENTRANCE_MARKDOWN_RULE = `Markdown is CommonMark with GitHub Flavored Markdown's tables, strikethrough, autolinks and task lists (not its footnotes, which the page does not draw), judged by the tree it parses to. Not kept: raw HTML of any kind; a picture, inline or by reference; a heading of the first or second level (a part of the page makes those); a task list (a checklist block does that); and a link, autolink or link reference definition whose address, as decoded, is anything but https: or http: with a host, mailto:, a path inside Clew that starts with a single slash and is not under /api/, or #part on the same page. An address with a backslash, white space or a control character is refused wherever it is. A text's tree is at most ${ENTRANCE_MARKDOWN_DEPTH_MAX} levels deep, and a text holds at most ${ENTRANCE_MARKDOWN_BRACKETS_MAX} of [ and of ], at most ${ENTRANCE_MARKDOWN_EMPHASES_MAX} runs of *, _ and ~ that touch a character other than white space, and at most ${ENTRANCE_MARKDOWN_UNDERLINES_MAX} lines of nothing but = or nothing but -.`;
/** Which texts the server parses, and how much of them one document may hold. */
export const ENTRANCE_MARKDOWN_PARSED_RULE = `A text is parsed only when it holds any of <, [, #, \\, *, _, ~, a control character other than a line break or a tab, or xmpp:, a line of nothing but list or quotation marks and spaces with = or - among them, or a line nested deeper than ${ENTRANCE_MARKDOWN_UNPARSED_DEPTH_MAX} quotations and list items; the texts of one document that are parsed hold at most ${ENTRANCE_MARKDOWN_PARSED_MAX} characters and ${ENTRANCE_MARKDOWN_PARSED_LINES_MAX} lines together, each | counting as one more line, and the others are not counted.`;
const markdown = (maxLength: number, description: string) =>
  Type.String({ maxLength, description: `Swedish, Markdown. ${description} ${ENTRANCE_MARKDOWN_RULE}` });
const id = Type.String({
  minLength: 1,
  maxLength: 40,
  pattern: '^[a-z0-9][a-z0-9-]*$',
  description:
    'Chosen by the editor that writes the page, unique within the page across its parts, blocks and everything inside them: what a checklist keeps its ticks by in the browser, and what an edit names. Never shown.',
});
const blockTitle = (description: string) => text(ENTRANCE_BLOCK_TITLE_MAX, `Swedish. ${description}`);
/** The address name of a page inside its entrance: its page is `/entrances/<entrance>/<page>`. */
export const EntrancePageSlugSchema = Type.String({
  minLength: 1,
  maxLength: ENTRANCE_SLUG_MAX,
  pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
});
export const EntrancePartSchema = object(
  {
    kind: Type.Literal('part'),
    id,
    heading: text(
      ENTRANCE_HEADING_MAX,
      'Swedish. The part\'s heading, of the second level: "Tre grupper behöver olika information".',
    ),
    short: text(
      ENTRANCE_PART_SHORT_MAX,
      'Swedish. Its name in the page\'s own menu, written by the editor: "Vem du når".',
    ),
  },
  'Starts a part of the page ("Ny del"). Everything after it until the next is the part\'s. The page\'s own menu lists the parts by their short names.',
);
export const EntranceTextBlockSchema = object(
  {
    kind: Type.Literal('text'),
    id,
    text: markdown(ENTRANCE_TEXT_MAX, 'Paragraphs, lists, sub-headings, quotations, tables.'),
  },
  'Text.',
);
export const EntranceNoticeBlockSchema = object(
  {
    kind: Type.Literal('notice'),
    id,
    tone: Type.Union([Type.Literal('info'), Type.Literal('tip'), Type.Literal('warning')], {
      description: '"Viktigt att veta", "Tips" or "Varning".',
    }),
    title: blockTitle('The notice\'s heading: "Informera dem som påverkas".'),
    text: Type.Optional(markdown(ENTRANCE_BLOCK_TEXT_MAX, 'What it says under its heading.')),
  },
  'A notice: something important to know, a tip or a warning.',
);
const pageCardItem = Type.Union([
  EntranceViewItemSchema,
  EntranceActionItemSchema,
  EntranceLinkItemSchema,
  EntrancePageItemSchema,
]);
export const EntrancePageCardSchema = Type.Union([
  object(
    {
      id,
      title: blockTitle("The card's title."),
      text: Type.Optional(markdown(ENTRANCE_BLOCK_TEXT_MAX, 'What it says: often a short list.')),
      figure: Type.Optional(
        text(ENTRANCE_CARD_FIGURE_MAX, 'Swedish. A figure drawn large above the text, which is its sentence: "70 %".'),
      ),
    },
    'A card written on the page.',
  ),
  object(
    {
      id,
      item: {
        ...pageCardItem,
        description:
          "What the card leads to: a view, an action, a link or another page of the entrance, stored as an entrance's item is (its `key` unique in the whole document) and resolved for each reader as one, so a card that resolves to nothing is not drawn.",
      },
    },
    "A card that leads to something, drawn as an entrance's card is.",
  ),
]);
export type EntrancePageCard = Static<typeof EntrancePageCardSchema>;
export const EntranceCardsBlockSchema = object(
  {
    kind: Type.Literal('cards'),
    id,
    layout: Type.Optional(
      Type.Union([Type.Literal('grid'), Type.Literal('steps'), Type.Literal('folds')], {
        description:
          'How the cards are drawn: side by side (the default), as numbered steps of a sequence, or as fold-outs whose title opens the text.',
      }),
    ),
    cards: Type.Array(EntrancePageCardSchema, { minItems: 1, maxItems: ENTRANCE_CARDS_MAX }),
  },
  'A group of cards, written or leading somewhere.',
);
const column = object({
  title: text(80, 'Swedish. The column\'s title: "Gör så här", "Undvik", "Före", "Efter".'),
  mark: Type.Optional(
    Type.Union([Type.Literal('good'), Type.Literal('bad')], {
      description: 'A mark beside the title, when it has one.',
    }),
  ),
  text: markdown(ENTRANCE_BLOCK_TEXT_MAX, 'What the column says, often a list.'),
});
export const EntranceComparisonBlockSchema = object(
  { kind: Type.Literal('comparison'), id, columns: Type.Array(column, { minItems: 2, maxItems: 2 }) },
  'Two titled columns side by side: do and avoid, allowed and not, before and after.',
);
export const EntranceChecklistBlockSchema = object(
  {
    kind: Type.Literal('checklist'),
    id,
    groups: Type.Array(
      object({
        id,
        title: blockTitle('The group\'s heading: "Före evenemanget".'),
        items: Type.Array(
          object({
            id,
            label: blockTitle('What is ticked: "Vad, var och när står först".'),
            description: Type.Optional(text(500, 'Swedish. A line under it.')),
          }),
          { minItems: 1, maxItems: ENTRANCE_CHECKLIST_ITEMS_MAX },
        ),
      }),
      { minItems: 1, maxItems: ENTRANCE_CHECKLIST_GROUPS_MAX },
    ),
  },
  "A checklist in groups under headings, with a count and a reset. The ticks stay in the reader's browser (D165 item 9).",
);
export const EntranceChooserBlockSchema = object(
  {
    kind: Type.Literal('chooser'),
    id,
    question: blockTitle('What the reader chooses: "Hur stort är evenemanget?".'),
    as: Type.Optional(
      Type.Union([Type.Literal('list'), Type.Literal('tabs')], {
        description: 'Drawn as a list of choices (the default) or as tabs.',
      }),
    ),
    options: Type.Array(
      object({
        id,
        label: blockTitle('The choice.'),
        title: Type.Optional(blockTitle('The heading of what holds for it.')),
        text: markdown(ENTRANCE_BLOCK_TEXT_MAX, 'What holds for this choice.'),
      }),
      { minItems: 2, maxItems: ENTRANCE_CHOICES_MAX },
    ),
  },
  'A chooser: the reader picks a situation and reads what holds for it.',
);
/** The most points one answer gives or takes. */
export const ENTRANCE_ANSWER_POINTS_MAX = 100;
/** What an outcome's range may name: no sum of points can lie outside it. */
const outcomeBound = {
  minimum: -ENTRANCE_ANSWER_POINTS_MAX * ENTRANCE_QUESTIONS_MAX,
  maximum: ENTRANCE_ANSWER_POINTS_MAX * ENTRANCE_QUESTIONS_MAX,
};
/**
 * How questions with an outcome are scored and what a block must be so that every reader gets an answer: the words the
 * schema carries and the server and the reader's page follow.
 */
export const ENTRANCE_QUESTIONS_RULES = {
  correct:
    'a test: each question has exactly one right answer and no answer gives points or leads to an outcome; the result is the number right, 0 to the number of questions, and the outcome is the one whose range holds it, if any. An outcome of a test has a range that some number right falls in, and no two ranges share a number.',
  points:
    "each answer gives its points (0 if it gives none) and the result is their sum. The first answer chosen, in the questions' order, that leads to an outcome of its own decides the outcome; otherwise it is the one whose range holds the sum. Every outcome is reached: it has a range that some sum falls in, or an answer leads to it. No two ranges share a sum, and every sum the answers can give, when no answer chosen leads to an outcome of its own, falls in one of them.",
} as const;
export const EntranceQuestionsBlockSchema = object(
  {
    kind: Type.Literal('questions'),
    id,
    title: Type.Optional(blockTitle("The block's heading.")),
    scoring: Type.Union([Type.Literal('correct'), Type.Literal('points')], {
      description: `\`correct\`: ${ENTRANCE_QUESTIONS_RULES.correct} \`points\`: ${ENTRANCE_QUESTIONS_RULES.points}`,
    }),
    questions: Type.Array(
      object({
        id,
        text: text(500, 'Swedish. The question.'),
        answers: Type.Array(
          object({
            id,
            label: blockTitle('The answer.'),
            correct: Type.Optional(Type.Boolean({ description: 'With `correct`: the right answer.' })),
            points: Type.Optional(
              Type.Integer({
                minimum: -ENTRANCE_ANSWER_POINTS_MAX,
                maximum: ENTRANCE_ANSWER_POINTS_MAX,
                description: 'With `points`: what it gives; 0 if absent.',
              }),
            ),
            outcome: Type.Optional({
              ...id,
              description: 'With `points`: the outcome this answer leads to, whatever the sum.',
            }),
            explanation: Type.Optional(markdown(ENTRANCE_BLOCK_TEXT_MAX, 'Said once it is answered.')),
          }),
          { minItems: 2, maxItems: ENTRANCE_ANSWERS_MAX },
        ),
      }),
      { minItems: 1, maxItems: ENTRANCE_QUESTIONS_MAX },
    ),
    outcomes: Type.Array(
      object({
        id,
        title: blockTitle('The outcome.'),
        text: Type.Optional(markdown(ENTRANCE_BLOCK_TEXT_MAX, 'What it means.')),
        min: Type.Optional(
          Type.Integer({ ...outcomeBound, description: 'The least sum (or number right) it is for.' }),
        ),
        max: Type.Optional(
          Type.Integer({ ...outcomeBound, description: 'The greatest sum (or number right) it is for.' }),
        ),
      }),
      { maxItems: ENTRANCE_OUTCOMES_MAX },
    ),
  },
  'Questions with an outcome: a test with right answers, a level guide by points, or a decision path.',
);
export const EntranceCopyBlockSchema = object(
  {
    kind: Type.Literal('copy'),
    id,
    title: Type.Optional(blockTitle('What the text is.')),
    text: text(ENTRANCE_COPY_MAX, 'Swedish. Plain text, copied as it stands: a sentence or a prompt.'),
  },
  'A text to copy.',
);
export const EntranceFilesBlockSchema = object(
  {
    kind: Type.Literal('files'),
    id,
    files: Type.Array(
      object({
        id,
        name: blockTitle("The file's name as the reader sees it."),
        description: Type.Optional(text(500, 'Swedish. A line under it.')),
        file: Type.String({
          minLength: 1,
          maxLength: 200,
          description:
            'Where the file is kept. Not settled (D165, "Not established"), so no draft may hold this block yet.',
        }),
      }),
      { minItems: 1, maxItems: ENTRANCE_FILES_MAX },
    ),
  },
  'Files to take: templates and documents. Not usable yet.',
);
/**
 * Who a contact person is, as a role read from the directory when the page is read, never a person (D165 item 9):
 * `position`, the holder of a position the directory pushes (`position:<code>`, D108 item 5) nearest the reader in the
 * organisation's tree; `manager`, whoever leads the reader's own unit, or the nearest unit above it that someone other
 * than the reader leads.
 */
export const EntranceContactRoleSchema = Type.Union([
  object({ kind: Type.Literal('position'), code: Type.String({ minLength: 1, maxLength: 200 }) }),
  object({ kind: Type.Literal('manager') }),
]);
export type EntranceContactRole = Static<typeof EntranceContactRoleSchema>;
export const EntranceContactBlockSchema = object(
  {
    kind: Type.Literal('contact'),
    id,
    role: EntranceContactRoleSchema,
    line: Type.Optional(
      text(
        ENTRANCE_LINE_MAX,
        'Swedish. What the person is to the reader: "Kommunikationsansvarig för din förvaltning".',
      ),
    ),
  },
  'A contact person by role. Not drawn for a reader for whom nobody holds the role.',
);
export const EntranceAssistantBlockSchema = object(
  { kind: Type.Literal('assistant'), id, assistant: assistantId, line },
  "An assistant with the page's knowledge. Not usable yet.",
);
/** One block of a page: a closed union by `kind` (D165 item 3). */
export const EntranceBlockSchema = Type.Union([
  EntranceTextBlockSchema,
  EntranceNoticeBlockSchema,
  EntranceCardsBlockSchema,
  EntranceComparisonBlockSchema,
  EntranceChecklistBlockSchema,
  EntranceChooserBlockSchema,
  EntranceQuestionsBlockSchema,
  EntranceCopyBlockSchema,
  EntranceFilesBlockSchema,
  EntranceContactBlockSchema,
  EntranceAssistantBlockSchema,
]);
export type EntranceBlock = Static<typeof EntranceBlockSchema>;
export type EntrancePart = Static<typeof EntrancePartSchema>;
/**
 * A guidance page (D165 item 8): one JSON document of blocks inside the entrance's document, written in Clew. Its
 * entries are in the order drawn: blocks, and the parts that divide them, every block after a part being that part's.
 */
export const EntrancePageSchema = object({
  key: {
    ...key,
    description: 'Unique in the document across views, sections, items and pages: what a `page` item names.',
  },
  slug: EntrancePageSlugSchema,
  title: text(ENTRANCE_PAGE_TITLE_MAX, 'Swedish. The page\'s title: "Kommunicera evenemang".'),
  line: Type.Optional(text(ENTRANCE_LINE_MAX, 'Swedish. The line under the title.')),
  blocks: Type.Array(
    Type.Union([
      EntrancePartSchema,
      EntranceTextBlockSchema,
      EntranceNoticeBlockSchema,
      EntranceCardsBlockSchema,
      EntranceComparisonBlockSchema,
      EntranceChecklistBlockSchema,
      EntranceChooserBlockSchema,
      EntranceQuestionsBlockSchema,
      EntranceCopyBlockSchema,
      EntranceFilesBlockSchema,
      EntranceContactBlockSchema,
      EntranceAssistantBlockSchema,
    ]),
    { maxItems: ENTRANCE_PAGE_BLOCKS_MAX },
  ),
});
export type EntrancePage = Static<typeof EntrancePageSchema>;
export type EntrancePageEntry = EntrancePage['blocks'][number];
/**
 * The entrance's document (D165 item 4): what the draft and the published entrance each are. Views, sections and items
 * are in the order they are drawn. A draft may have no view yet; one is needed to publish. Its guidance pages are in
 * it, so publishing is still one write and an export is one file.
 */
export const EntranceDocumentSchema = object({
  name: text(ENTRANCE_NAME_MAX, 'Swedish. The entrance\'s name, its page\'s title: "Kommunikation".'),
  line: Type.Optional(text(ENTRANCE_LINE_MAX, "Swedish. The line under the entrance's name.")),
  audience: {
    ...ConnectorAudienceSchema,
    description:
      'Who may read the entrance, tested by the one rule for audiences (D160). Anyone outside it is answered as for an address nobody made.',
  },
  views: Type.Array(EntranceViewSchema, { maxItems: ENTRANCE_VIEWS_MAX }),
  pages: Type.Optional(
    Type.Array(EntrancePageSchema, {
      maxItems: ENTRANCE_PAGES_MAX,
      description: 'The guidance pages, in no order of their own: the entrance places them with `page` items.',
    }),
  ),
});
export type EntranceDocument = Static<typeof EntranceDocumentSchema>;
/**
 * The rules the server holds a document to beyond its schema, when it is saved or taken in, in the words the published
 * schema carries: made from the constants and the rules of this file, so the schema and the server cannot drift.
 */
export const ENTRANCE_DOCUMENT_RULES: readonly string[] = [
  `The whole document is at most ${ENTRANCE_DOCUMENT_MAX} characters as JSON.`,
  'Every key is unique in the document, across views, sections, items, pages and the items of cards that lead somewhere; every id is unique within its page, across its parts, blocks and everything inside them.',
  'A page item, in a view or on a card, names a page the document holds, and no two pages have one address.',
  `A view holds at most ${ENTRANCE_VIEW_FIGURES_MAX} figures; the views hold at most ${ENTRANCE_ITEMS_MAX} items in all, and the pages at most ${ENTRANCE_PAGE_REFERENCES_MAX} cards that lead somewhere.`,
  'Names, headings, titles, labels, questions and the texts of a text block, a column, a choice and a text to copy are not empty once trimmed; a contact by position names a position.',
  `Blocks of the kinds ${ENTRANCE_BLOCKS_NOT_YET.join(' and ')} are not used yet: where a file is kept, and whether a page's text may be given to an assistant, are not settled.`,
  `Questions with an outcome, scored \`correct\`: ${ENTRANCE_QUESTIONS_RULES.correct}`,
  `Questions with an outcome, scored \`points\`: ${ENTRANCE_QUESTIONS_RULES.points}`,
  ENTRANCE_MARKDOWN_RULE,
  ENTRANCE_MARKDOWN_PARSED_RULE,
];
/**
 * The entrance's document as JSON Schema (draft 2020-12): what an export is and an import must be, and what one
 * installation hands another (D165, answer 8). Published as `docs/protocol/entrance-document.schema.json`, generated
 * from this contract by `bun run docs:generate`; its description says every rule of `ENTRANCE_DOCUMENT_RULES`.
 */
export function entranceDocumentSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://clew.dev/entrances/1/entrance-document.schema.json',
    title: 'Clew entrance document',
    description: [
      'An audience entrance of Clew (D165): its name, who reads it, its views with sections of items, and its guidance pages made of blocks. Text is Swedish. An item stores what it points at and nothing of it: in another installation a reference that does not resolve is kept and not drawn. Beyond this schema, the server holds a document to these rules when it is saved or taken in:',
      ...ENTRANCE_DOCUMENT_RULES.map(rule => `- ${rule}`),
    ].join('\n'),
    ...EntranceDocumentSchema,
  };
}

/** What an item points at, without its key and line: an item, or an offer that would become one. */
export type EntranceItemTarget =
  | { kind: 'view'; capability: string }
  | { kind: 'figure'; connector: string; area: string }
  | { kind: 'assistant'; id: string }
  | { kind: 'action'; capability: string }
  | { kind: 'link'; address: string }
  | { kind: 'page'; page: string }
  | { kind: 'tool'; id: string };
/**
 * What an item points at, as one string: `view:<capability>`, `figure:<connector>/<area>`, `assistant:<connector>:<ref>`,
 * `action:<capability>`, `link:<address>`, `page:<page key>`, `tool:<connector>:<ref>`. Two items with the same
 * reference point at the same thing. What an offer is matched to an item by (`EntranceOffer.ref`).
 */
export const entranceItemRef = (item: EntranceItemTarget): string => {
  switch (item.kind) {
    case 'view':
      return `view:${item.capability}`;
    case 'figure':
      return `figure:${item.connector}/${item.area}`;
    case 'assistant':
      return `assistant:${item.id}`;
    case 'action':
      return `action:${item.capability}`;
    case 'link':
      return `link:${item.address}`;
    case 'page':
      return `page:${item.page}`;
    case 'tool':
      return `tool:${item.id}`;
  }
};

/** The longest reference an item may have: a link's, `link:` and its address. */
export const ENTRANCE_ITEM_REF_MAX = 'link:'.length + ENTRANCE_ADDRESS_MAX;
/**
 * The most stars that count for one person, every entrance counted. A star counts while its entrance is published, the
 * person is in its audience and the thing is placed in its published views (a published document that no longer fits
 * the contract places nothing); one that does not count is kept, so that its card comes back with the rights.
 */
export const FAVOURITES_MAX = 24;
/**
 * The most stars one person holds, counting or not. A star that would pass it first takes away the oldest of the
 * person's stars that do not count.
 */
export const FAVOURITES_KEPT_MAX = 100;
/**
 * An item's reference (`entranceItemRef`), as the server gives it with every item it resolves, so the page never builds
 * one: what a star is kept by.
 */
const ref = Type.String({
  minLength: 1,
  maxLength: ENTRANCE_ITEM_REF_MAX,
  description: 'What the item points at (`entranceItemRef`): what a star on it is kept by.',
});

// --- What a reader gets -------------------------------------------------------------------------------------------

const instant = Type.String({ format: 'date-time', maxLength: 40 });
/** Where an item stands in its section's stored order, so an assistant that arrives later is drawn in its place. */
const order = Type.Integer({ minimum: 0, maximum: ENTRANCE_SECTION_ITEMS_MAX - 1 });
const source = Type.String({ description: 'Swedish. The label of the system the thing lives in, as on cards.' });
const name = Type.String({ description: "Swedish. The thing's name as its source gives it." });
export const EntranceReadViewItemSchema = object({
  kind: Type.Literal('view'),
  key,
  ref,
  order,
  capability,
  name: { ...name, description: "The view's row in the menu, or the read's title when it has none." },
  connector,
  source,
  line,
  path: Type.String({
    description:
      "Clew's page the view opens at: the read's own page where Clew has one, else `/tools/<capability>`. The page adds the way back to the entrance (`from`).",
  }),
});
export const EntranceReadFigureItemSchema = object({
  kind: Type.Literal('figure'),
  key,
  ref,
  order,
  connector,
  area,
  name: {
    ...name,
    description: "The area's title. The figure's own label, value and what it opens come with its value.",
  },
  source,
  line,
});
export const EntranceReadActionItemSchema = object({
  kind: Type.Literal('action'),
  key,
  ref,
  order,
  capability,
  name: { ...name, description: "The action's title." },
  connector,
  source,
  line,
});
export const EntranceReadLinkItemSchema = object({
  kind: Type.Literal('link'),
  key,
  ref,
  order,
  address,
  name: text(ENTRANCE_LINK_NAME_MAX, "Swedish. The link's name, the editor's."),
  line,
});
const pagePath = Type.String({ description: "The page's address in Clew: `/entrances/<entrance>/<page>`." });
export const EntranceReadPageItemSchema = object({
  kind: Type.Literal('page'),
  key,
  ref,
  order,
  page: key,
  slug: EntrancePageSlugSchema,
  name: text(ENTRANCE_PAGE_TITLE_MAX, "The page's title."),
  line,
  path: pagePath,
});
/**
 * An item resolved for one reader. Assistants and tools are not among them: they come from `EntranceAssistants` and
 * `EntranceTools`, read after the page's first answer, since each is asked of its source.
 */
export const EntranceReadItemSchema = Type.Union([
  EntranceReadViewItemSchema,
  EntranceReadFigureItemSchema,
  EntranceReadActionItemSchema,
  EntranceReadLinkItemSchema,
  EntranceReadPageItemSchema,
]);
export type EntranceReadItem = Static<typeof EntranceReadItemSchema>;
export const EntranceReadSectionSchema = object(
  {
    key,
    heading: Type.String(),
    line: Type.Optional(Type.String()),
    items: Type.Array(EntranceReadItemSchema, { maxItems: ENTRANCE_SECTION_ITEMS_MAX }),
  },
  'A section with what in it resolves for the reader. A section where nothing resolves is left out, unless it holds an assistant or a tool: then it is here with what else it has, and the page draws it once it has an item to draw.',
);
export type EntranceReadSection = Static<typeof EntranceReadSectionSchema>;
export const EntranceReadViewSchema = object({
  key,
  name: Type.String(),
  sections: Type.Array(EntranceReadSectionSchema, { maxItems: ENTRANCE_SECTIONS_MAX }),
});
export type EntranceReadView = Static<typeof EntranceReadViewSchema>;
/**
 * `GET /api/entrances/<slug>`: the published entrance resolved for one reader, every view of it, and the view that
 * opens first for them. Never the draft. A figure's value and the entrance's assistants are read after this answer,
 * so that a slow system costs one tile and not the page.
 */
export const EntranceReadingSchema = object({
  slug: EntranceSlugSchema,
  name: Type.String(),
  line: Type.Optional(Type.String()),
  opensFirst: key,
  views: Type.Array(EntranceReadViewSchema, { minItems: 1, maxItems: ENTRANCE_VIEWS_MAX }),
  keeps: Type.Boolean({
    description:
      'The reader may change this entrance\'s draft: they are among its editors or hold `admin.entrances`. What shows the page\'s "Redigera".',
  }),
  starred: Type.Array(ref, {
    maxItems: FAVOURITES_KEPT_MAX,
    description:
      "The references (`ref`) of this entrance's things the reader has starred, in the order starred. A reference may name a thing the page does not draw for them now; a star gives no access.",
  }),
});
export type EntranceReading = Static<typeof EntranceReadingSchema>;
/** `GET /api/entrances`: the published entrances the reader may read, by name, for where entrances are reached from. */
export const EntranceListingSchema = object({
  entrances: Type.Array(object({ slug: EntranceSlugSchema, name: Type.String(), line: Type.Optional(Type.String()) })),
});
export type EntranceListing = Static<typeof EntranceListingSchema>;
/**
 * What one person has of a published entrance in the overview: `reads`, they are in its audience; `keeps`, they keep it
 * (among its editors, or `admin.entrances`) and are outside its audience, so they read it as its keeper; `none`,
 * neither, so it is named and cannot be opened.
 */
export const EntranceOverviewAccessSchema = Type.Union([
  Type.Literal('reads'),
  Type.Literal('keeps'),
  Type.Literal('none'),
]);
export type EntranceOverviewAccess = Static<typeof EntranceOverviewAccessSchema>;
/**
 * One published entrance in the overview, for everyone signed in (the product owner, 2026-12-05). Its published name and
 * line, what the person has of it, and its address name only when they may open it (`reads` or `keeps`). A row with
 * `none` carries the name, the line and `access`, and nothing else: no address, audience, editors or counts.
 */
export const EntranceOverviewRowSchema = object({
  name: Type.String({ description: "Swedish. The published entrance's name." }),
  line: Type.Optional(Type.String({ description: "Swedish. The published entrance's line under its name." })),
  access: EntranceOverviewAccessSchema,
  slug: Type.Optional({
    ...EntranceSlugSchema,
    description:
      'The address name, `/entrances/<slug>`: present when `access` is `reads` or `keeps`, absent when `none`.',
  }),
});
export type EntranceOverviewRow = Static<typeof EntranceOverviewRowSchema>;
/**
 * `GET /api/entrances/overview`: every published entrance, for everyone signed in, those the person may not read named
 * and not to be opened, in the order of the reader's list (`GET /api/entrances`: by name, Swedish order). An entrance
 * with no published document is in no overview, its keepers' included (they find it under Administration › Ingångar).
 * `makes`: the person holds `admin.entrances`, so the page may offer to make a new one.
 */
export const EntranceOverviewSchema = object({
  entrances: Type.Array(EntranceOverviewRowSchema),
  makes: Type.Boolean({ description: 'The person holds `admin.entrances` and may make a new entrance.' }),
});
export type EntranceOverview = Static<typeof EntranceOverviewSchema>;
/**
 * `GET /api/entrances/<slug>/figures/<key>`: one placed figure's value for the reader, as Hem draws an area's (D54):
 * the connector's answer with `opens` resolved when the reader may open it, and the time Clew read it. A connector that
 * did not answer is the one warning figure (`unavailable`); null when it answered none.
 */
export const EntranceFigureValueSchema = object({ figure: Type.Union([AreaFigureSchema, Type.Null()]) });
export type EntranceFigureValue = Static<typeof EntranceFigureValueSchema>;
export const EntranceReadAssistantSchema = object({
  kind: Type.Literal('assistant'),
  key,
  ref,
  view: key,
  section: key,
  order,
  id: assistantId,
  name: { ...name, description: "The assistant's name in its source." },
  connector,
  source,
  line,
});
export type EntranceReadAssistant = Static<typeof EntranceReadAssistantSchema>;
/**
 * `GET /api/entrances/<slug>/assistants`: the entrance's assistants the reader may ask, each with the view, section and
 * order it is drawn at. Asked of the sources once per reader and kept for a short time.
 */
export const EntranceAssistantsSchema = object({ assistants: Type.Array(EntranceReadAssistantSchema) });
export type EntranceAssistants = Static<typeof EntranceAssistantsSchema>;
const toolFacts = {
  model: Type.Boolean({ description: 'Some step of the tool calls a model, as its source declares.' }),
  kept: Type.Boolean({
    description:
      "Whether the source keeps the tool's runs (D166 item 9): `false`, what was handed in and the result are erased once the answer has been given.",
  }),
};
/**
 * A tool of the entrance the reader may run (D166 item 2), where it is drawn: the view, the section and its place
 * there, the connector and the tool's `ref` the tool's page is reached by, and what the source's declaration says of it
 * now, read as the reader.
 */
export const EntranceReadToolSchema = object({
  kind: Type.Literal('tool'),
  key,
  ref,
  view: key,
  section: key,
  order,
  id: toolId,
  connector,
  tool: ToolRefSchema,
  name: { ...name, description: "The tool's name in its source." },
  description: Type.Optional(
    Type.String({ description: 'What the tool is for, as its author wrote it in its source.' }),
  ),
  ...toolFacts,
  source,
  line,
});
export type EntranceReadTool = Static<typeof EntranceReadToolSchema>;
/**
 * `GET /api/entrances/<slug>/tools`: the entrance's tools the reader may run, each where it is drawn. Each placed tool is
 * checked with its declaration as the reader (D166 item 2: never looked for in a listing), once per reader and kept for
 * a short time, as the assistants are; a tool the source does not answer for the reader is left out (D175 item 5).
 */
export const EntranceToolsSchema = object({ tools: Type.Array(EntranceReadToolSchema) });
export type EntranceTools = Static<typeof EntranceToolsSchema>;
/**
 * The person who holds a contact block's role for one reader, as the directory gives a colleague to them (their page,
 * `/people/<id>`, says the same): the name, what they are called, the unit of their main employment, and how to reach
 * them. Read when the page is read; nothing of it is kept in the entrance.
 */
export const EntranceContactPersonSchema = object({
  id: Type.Optional(
    Type.String({
      description:
        "Clew's id of the person, whose page is `/people/<id>`: only where they have one, a user name the directory gave. Without it the block names the person and how to reach them, and leads nowhere.",
    }),
  ),
  name: Type.String(),
  title: Type.Optional(Type.String()),
  unit: Type.Optional(Type.String({ description: 'The label of the unit of their main employment.' })),
  hasPhoto: Type.Optional(Type.Literal(true)),
  email: Type.Optional(Type.String()),
  phones: Type.Optional(Type.Array(object({ type: Type.String(), value: Type.String() }))),
});
export type EntranceContactPerson = Static<typeof EntranceContactPersonSchema>;
/** A card of a page as a reader gets it: as written, or what it leads to resolved as an entrance's item is. */
export const EntranceReadPageCardSchema = Type.Union([
  object({
    id,
    title: Type.String(),
    text: Type.Optional(Type.String()),
    figure: Type.Optional(Type.String()),
  }),
  object({
    id,
    item: Type.Union([
      EntranceReadViewItemSchema,
      EntranceReadActionItemSchema,
      EntranceReadLinkItemSchema,
      EntranceReadPageItemSchema,
    ]),
  }),
]);
export type EntranceReadPageCard = Static<typeof EntranceReadPageCardSchema>;
/**
 * A block as a reader gets it: as stored, except a group of cards, whose cards that lead to nothing for the reader are
 * left out (and the block with them when none is left), and a contact person, resolved for the reader or left out. A
 * block of a kind not usable yet is never in it.
 */
export const EntranceReadBlockSchema = Type.Union([
  EntrancePartSchema,
  EntranceTextBlockSchema,
  EntranceNoticeBlockSchema,
  object({
    kind: Type.Literal('cards'),
    id,
    layout: EntranceCardsBlockSchema.properties.layout,
    cards: Type.Array(EntranceReadPageCardSchema, { minItems: 1, maxItems: ENTRANCE_CARDS_MAX }),
  }),
  EntranceComparisonBlockSchema,
  EntranceChecklistBlockSchema,
  EntranceChooserBlockSchema,
  EntranceQuestionsBlockSchema,
  EntranceCopyBlockSchema,
  object({
    kind: Type.Literal('contact'),
    id,
    line: Type.Optional(Type.String()),
    person: EntranceContactPersonSchema,
  }),
]);
export type EntranceReadBlock = Static<typeof EntranceReadBlockSchema>;
/** A page of the entrance in the page's menu of pages: every page of the entrance, in the order the entrance places them. */
export const EntranceReadPageRefSchema = object({
  key,
  slug: EntrancePageSlugSchema,
  title: Type.String(),
  path: pagePath,
});
/**
 * `GET /api/entrances/<slug>/pages/<page>`: one published guidance page resolved for the reader. `entrance` is the way
 * back; `pages` every page of the entrance, this one included, in the order the entrance places them (by its views,
 * sections and items, then those it places nowhere); `blocks` the page's parts and blocks in order. Never the draft:
 * outside the entrance's audience, unpublished and unknown answer the same 404 as the entrance does.
 */
export const EntrancePageReadingSchema = object({
  entrance: object({ slug: EntranceSlugSchema, name: Type.String(), path: Type.String() }),
  key,
  slug: EntrancePageSlugSchema,
  title: Type.String(),
  line: Type.Optional(Type.String()),
  path: pagePath,
  pages: Type.Array(EntranceReadPageRefSchema, { maxItems: ENTRANCE_PAGES_MAX }),
  blocks: Type.Array(EntranceReadBlockSchema, { maxItems: ENTRANCE_PAGE_BLOCKS_MAX }),
});
export type EntrancePageReading = Static<typeof EntrancePageReadingSchema>;

// --- A person's stars ("Mina verktyg") ----------------------------------------------------------------------------

/**
 * `PUT /api/favourites`: one star added or taken away. A star is kept as the entrance and the thing's reference in it
 * and nothing of the thing: starring something not placed in the published entrance, or that the person may not read
 * or use, is answered as for an address nobody made; taking away a star that is not there succeeds. At most
 * `FAVOURITES_MAX` of a person's stars count, and a person holds at most `FAVOURITES_KEPT_MAX`.
 */
export const FavouriteInput = object({
  entrance: EntranceSlugSchema,
  ref: { ...ref, description: "The thing's reference in the entrance, as its read gives it (`ref`)." },
  starred: Type.Boolean({ description: '`true` stars the thing, `false` takes its star away.' }),
});
export type FavouriteInputType = Static<typeof FavouriteInput>;
/** The answer to `PUT /api/favourites`: the person's stars in that entrance after the change, in the order starred. */
export const FavouriteStarredSchema = object({ starred: Type.Array(ref, { maxItems: FAVOURITES_KEPT_MAX }) });
export type FavouriteStarred = Static<typeof FavouriteStarredSchema>;
const starredIn = {
  entrance: {
    ...EntranceSlugSchema,
    description:
      "The entrance the thing was starred in: what a figure's value is read through (`GET /api/entrances/<entrance>/figures/<key>`) and the way to the entrance.",
  },
  entranceName: Type.String({
    description:
      "The published entrance's name: what tells apart one thing starred in two entrances, which stands on Start twice.",
  }),
  position: Type.Integer({
    minimum: 0,
    maximum: FAVOURITES_KEPT_MAX - 1,
    description:
      "The star's place in the order the person starred in, counted from 0 over all their stars: where the card stands on Start, and what `GET /api/favourites/sources` answers a pending one by. Not consecutive: a star that is not drawn keeps its place.",
  }),
};
/**
 * One starred thing as the person's Start draws it: the card the entrance's own read gives it (its `ref` included), the
 * entrance it was starred in and its place in the order starred. An assistant and a tool keep the view, section and
 * order they are drawn at there.
 */
export const FavouriteCardSchema = Type.Union([
  object({ ...EntranceReadViewItemSchema.properties, ...starredIn }),
  object({ ...EntranceReadFigureItemSchema.properties, ...starredIn }),
  object({ ...EntranceReadActionItemSchema.properties, ...starredIn }),
  object({ ...EntranceReadLinkItemSchema.properties, ...starredIn }),
  object({ ...EntranceReadPageItemSchema.properties, ...starredIn }),
  object({ ...EntranceReadAssistantSchema.properties, ...starredIn }),
  object({ ...EntranceReadToolSchema.properties, ...starredIn }),
]);
export type FavouriteCard = Static<typeof FavouriteCardSchema>;
/**
 * A starred assistant or tool whose source Clew has not been asked about for the person lately: drawn in its place while
 * `GET /api/favourites/sources` asks, and replaced by the card that answer gives it at the same `position`, or taken
 * away when that answer has none.
 */
export const FavouritePendingSchema = object({
  pending: Type.Literal(true),
  ...starredIn,
  ref,
  kind: Type.Union([Type.Literal('assistant'), Type.Literal('tool')]),
});
export type FavouritePending = Static<typeof FavouritePendingSchema>;
/**
 * `GET /api/favourites`: the person's starred things in the order starred, answered at once, without asking a source.
 * Each is resolved for them now through the same checks the entrance's own read makes; a starred assistant or tool from
 * what Clew keeps of the sources' last answer for the person, and pending where it keeps none. A star that does not
 * resolve (the thing is not placed any more, the entrance is unpublished or not theirs to read, the thing is not theirs
 * to use) is left out and kept, so it is back if the thing is.
 */
export const FavouritesAnswerSchema = object({
  items: Type.Array(Type.Union([FavouriteCardSchema, FavouritePendingSchema]), { maxItems: FAVOURITES_KEPT_MAX }),
});
export type FavouritesAnswer = Static<typeof FavouritesAnswerSchema>;
/**
 * `GET /api/favourites/sources`: the person's starred assistants and tools, each asked of its source as the entrance's
 * own reads ask (within their budgets, and kept a short time, so the next `GET /api/favourites` has them), at the
 * `position` the first answer gave them. One the source does not answer for the person is left out.
 */
export const FavouriteSourcesAnswerSchema = object({
  items: Type.Array(FavouriteCardSchema, { maxItems: FAVOURITES_KEPT_MAX }),
});
export type FavouriteSourcesAnswer = Static<typeof FavouriteSourcesAnswerSchema>;

// --- What an editor gets ------------------------------------------------------------------------------------------

/**
 * The names of the units and groups the audiences on the answer name, by id: a unit by its id, a group by its external
 * id (D68). An id with no name here is no longer in the directory.
 */
export const EntranceNamesSchema = object({
  units: Type.Record(Type.String(), Type.String()),
  groups: Type.Record(Type.String(), Type.String()),
});
export type EntranceNames = Static<typeof EntranceNamesSchema>;
const counts = object(
  Object.fromEntries(ENTRANCE_ITEM_KINDS.map(kind => [kind, Type.Integer({ minimum: 0 })])) as Record<
    EntranceItemKind,
    ReturnType<typeof Type.Integer>
  >,
  'How many items of each kind the draft holds, every view counted.',
);
const record = {
  id: Type.String(),
  slug: EntranceSlugSchema,
  editors: {
    ...ConnectorAudienceSchema,
    description:
      'Who keeps the entrance: units, groups or roles (D165 item 6). They change the draft, and publish unless `publishKept`.',
  },
  publishKept: Type.Boolean({ description: 'Publishing is kept to those who hold `admin.entrances`.' }),
  published: Type.Boolean({ description: 'A published document exists, so readers in its audience have a page.' }),
  changed: Type.Boolean({ description: 'The draft differs from what is published, or nothing is published yet.' }),
  updatedAt: instant,
  publishedAt: Type.Union([instant, Type.Null()]),
};
/** One row of Administration › Ingångar: the draft's name, line and views, what it holds, who reads and who keeps it. */
export const EntranceAdminRowSchema = object({
  ...record,
  name: Type.String(),
  line: Type.Optional(Type.String()),
  audience: {
    ...ConnectorAudienceSchema,
    description:
      "Who reads the entrance, as its draft says (D160): everyone signed in (`mode: 'all'`), or roles, units by id and groups by external id, whose names the list's `names` gives.",
  },
  views: Type.Array(Type.String(), { description: "The draft's views' names, in order." }),
  counts,
});
export type EntranceAdminRow = Static<typeof EntranceAdminRowSchema>;
/**
 * `GET /api/admin/entrances`: the entrances the person keeps, every one for whoever holds `admin.entrances`, and
 * whether they may make a new one. Empty for anyone else.
 */
export const EntranceAdminListSchema = object({
  entrances: Type.Array(EntranceAdminRowSchema),
  mayCreate: Type.Boolean(),
  names: EntranceNamesSchema,
});
export type EntranceAdminList = Static<typeof EntranceAdminListSchema>;
/**
 * Whether a draft item resolves for the editor reading it (the system design, section 4: the editor is told), with
 * the source's name and label when it does. A link always resolves. An item that does not may still resolve for
 * others: it was placed by someone who may use it. It is named too, without resolving, where the editor may know of its
 * connector (D23).
 */
export const EntranceItemCheckSchema = object({
  resolves: Type.Boolean(),
  name: Type.Optional(
    Type.String({
      description:
        "The thing's name as its source gives it. Given when the item resolves for the editor, and for a view, a figure or an action that does not when its connector is switched on and the editor is in its audience and its manifest still has the capability or the area: then `resolves` is false. Never for an assistant or a tool the source does not list for the editor, nor for a connector the editor may not know of.",
    }),
  ),
  source: Type.Optional(
    Type.String({ description: 'The label of the system the thing lives in, given with `name` and with `silent`.' }),
  ),
  silent: Type.Optional(
    Type.Literal(true, {
      description:
        'The system an assistant or a tool lives in did not answer when it was asked for the editor, so whether the item resolves for them is not known: `resolves` is false, `source` names the system and no `name` is given. Said only of a system the editor may have assistants or tools from (D23), never of one that answered that the editor may not use the thing.',
    }),
  ),
  nobody: Type.Optional(
    Type.Literal(true, {
      description:
        "The item resolves for the editor and for none of the people in the draft's audience: Clew would offer it to nobody who reads the entrance (D165 item 7, a count of 0). Said only of a view, a figure or an action that resolves for the editor, so it tells nothing of a thing the editor may not know of.",
    }),
  ),
});
export type EntranceItemCheck = Static<typeof EntranceItemCheckSchema>;
/** `GET /api/admin/entrances/<slug>` and every change's answer: the draft as its editors work on it. */
export const EntranceAdminViewSchema = object({
  ...record,
  draft: EntranceDocumentSchema,
  revision: Type.Integer({
    minimum: 1,
    description: "The draft's revision: what a change or a publish is made against and refused when it is stale.",
  }),
  publishedRevision: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()], {
    description: 'The draft revision that is published, or null when nothing is.',
  }),
  mayPublish: Type.Boolean(),
  mayManage: Type.Boolean({ description: 'The person holds `admin.entrances`: sets the editors and removes it.' }),
  items: Type.Record(Type.String(), EntranceItemCheckSchema, { description: "Each draft item's check, by its key." }),
  names: EntranceNamesSchema,
});
export type EntranceAdminView = Static<typeof EntranceAdminViewSchema>;
/**
 * How many of the entrance's readers Clew would offer a thing (D165 item 7), or that only the source can say: for an
 * assistant or a tool, "Avgörs i Eneo". A sum, never who. Left out where it is not yet counted.
 */
export const EntranceOfferedSchema = Type.Union([
  object({ count: Type.Integer({ minimum: 0 }), of: Type.Integer({ minimum: 0 }) }),
  Type.Literal('source-decides'),
]);
export type EntranceOffered = Static<typeof EntranceOfferedSchema>;
const offer = {
  ref: Type.String({ description: 'The reference an item placing it has (`entranceItemRef`).' }),
  name,
  description: Type.Optional(
    Type.String({
      description: "What the source declares about the thing: what the editor's line is first filled with.",
    }),
  ),
  connector,
  source,
};
/** One thing a connected system declares that the editor may use themselves, and so may place. */
export const EntranceOfferSchema = Type.Union([
  object({ kind: Type.Literal('view'), capability, ...offer, offered: Type.Optional(EntranceOfferedSchema) }),
  object({ kind: Type.Literal('figure'), area, ...offer, offered: Type.Optional(EntranceOfferedSchema) }),
  object({ kind: Type.Literal('assistant'), id: assistantId, ...offer, offered: Type.Literal('source-decides') }),
  object({ kind: Type.Literal('action'), capability, ...offer, offered: Type.Optional(EntranceOfferedSchema) }),
  object({
    kind: Type.Literal('tool'),
    id: toolId,
    tool: ToolRefSchema,
    ...offer,
    ...toolFacts,
    personal: Type.Boolean({
      description: "The tool is the editor's own in its source and not shared with them (D175 item 6).",
    }),
    offered: Type.Literal('source-decides'),
  }),
]);
export type EntranceOffer = Static<typeof EntranceOfferSchema>;
/**
 * `GET /api/admin/entrances/<slug>/offers`: everything the editor may place, the catalogue's answer for them as the
 * person they are, so an entrance cannot be used to learn what exists (the system design, section 7).
 */
export const EntranceOffersSchema = object({ offers: Type.Array(EntranceOfferSchema) });
export type EntranceOffers = Static<typeof EntranceOffersSchema>;

// --- What an editor sends -----------------------------------------------------------------------------------------

/**
 * Addresses no entrance may have, since Clew's own pages and routes stand there: `/admin/entrances/new` is where one is
 * made, and `/api/entrances/overview` is the overview of them all.
 */
export const ENTRANCE_SLUGS_RESERVED: readonly string[] = ['new', 'overview'];
/**
 * `POST /api/admin/entrances`: a new entrance, as a draft. Without a document it is made with one view, named as the
 * entrance and opened first for everyone, so it never stands without one; with one it is that document taken in, as
 * `GET /api/admin/entrances/<slug>/export` gives it (D165, answer 8), under `name`. `audience` is who reads it, and
 * replaces a document's; `editors` who keeps it, nobody but `admin.entrances` when left out. Its address may not be one
 * of `ENTRANCE_SLUGS_RESERVED`.
 */
export const EntranceCreateInput = object({
  slug: EntranceSlugSchema,
  name: text(ENTRANCE_NAME_MAX, "Swedish. The entrance's name; a document taken in is given this name."),
  document: Type.Optional(EntranceDocumentSchema),
  audience: Type.Optional({
    ...ConnectorAudienceSchema,
    description:
      "Who may read the entrance (D160). Everyone signed in when left out and no document is taken in; a document's own when one is; given, it is the entrance's either way.",
  }),
  editors: Type.Optional({
    ...ConnectorAudienceSchema,
    description:
      'Who keeps the entrance: units, groups or roles (D165 item 6). Nobody chosen when left out: only those who hold `admin.entrances` change it.',
  }),
});
export type EntranceCreateInputType = Static<typeof EntranceCreateInput>;
const revision = Type.Integer({ minimum: 1, description: "The draft's revision the change was made against." });
/** `PUT /api/admin/entrances/<slug>/draft`: the whole draft, as the editor has it now. */
export const EntranceChangeInput = object({ id: record.id, revision, document: EntranceDocumentSchema });
export type EntranceChangeInputType = Static<typeof EntranceChangeInput>;
/** `POST /api/admin/entrances/<slug>/publish`: the draft revision the editor publishes, which must still be the draft. */
export const EntrancePublishInput = object({ id: record.id, revision });
export type EntrancePublishInputType = Static<typeof EntrancePublishInput>;
/** `PUT /api/admin/entrances/<slug>/editors`: who keeps the entrance, and whether publishing is kept to fewer. */
const editorSettings = { editors: ConnectorAudienceSchema, publishKept: Type.Boolean() };
export const EntranceEditorsInput = object({
  expected: object({ id: record.id, ...editorSettings }),
  ...editorSettings,
});
export function entranceEditorSettings({
  id,
  editors,
  publishKept,
}: Pick<EntranceAdminRow, 'id' | 'editors' | 'publishKept'>) {
  return { id, editors, publishKept };
}
export type EntranceEditorsInputType = Static<typeof EntranceEditorsInput>;
