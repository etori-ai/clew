import { Type, type Static, type TSchema } from 'typebox';
import { AreaFigureSchema, ConnectorAudienceSchema } from './index';
import { HandoverAssistantSchema } from './handover';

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

/** The kinds of item an entrance holds in its first step (D165 items 2 and 10). A tool and a guidance page come later. */
export const ENTRANCE_ITEM_KINDS = ['view', 'figure', 'assistant', 'action', 'link'] as const;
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
/** The longest body a change of the draft may be: the largest document, with room for escaped characters. */
export const ENTRANCE_BODY_MAX = 400_000;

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
/** One item of a section: a closed union by `kind` (D165 item 2). */
export const EntranceItemSchema = Type.Union([
  EntranceViewItemSchema,
  EntranceFigureItemSchema,
  EntranceAssistantItemSchema,
  EntranceActionItemSchema,
  EntranceLinkItemSchema,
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
/**
 * The entrance's document (D165 item 4): what the draft and the published entrance each are. Views, sections and items
 * are in the order they are drawn. A draft may have no view yet; one is needed to publish.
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
});
export type EntranceDocument = Static<typeof EntranceDocumentSchema>;

/** What an item points at, without its key and line: an item, or an offer that would become one. */
export type EntranceItemTarget =
  | { kind: 'view'; capability: string }
  | { kind: 'figure'; connector: string; area: string }
  | { kind: 'assistant'; id: string }
  | { kind: 'action'; capability: string }
  | { kind: 'link'; address: string };
/**
 * What an item points at, as one string: `view:<capability>`, `figure:<connector>/<area>`, `assistant:<connector>:<ref>`,
 * `action:<capability>`, `link:<address>`. Two items with the same reference point at the same thing. What an offer is
 * matched to an item by (`EntranceOffer.ref`).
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
  }
};

// --- What a reader gets -------------------------------------------------------------------------------------------

const instant = Type.String({ format: 'date-time', maxLength: 40 });
/** Where an item stands in its section's stored order, so an assistant that arrives later is drawn in its place. */
const order = Type.Integer({ minimum: 0, maximum: ENTRANCE_SECTION_ITEMS_MAX - 1 });
const source = Type.String({ description: 'Swedish. The label of the system the thing lives in, as on cards.' });
const name = Type.String({ description: "Swedish. The thing's name as its source gives it." });
export const EntranceReadViewItemSchema = object({
  kind: Type.Literal('view'),
  key,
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
  order,
  address,
  name: text(ENTRANCE_LINK_NAME_MAX, "Swedish. The link's name, the editor's."),
  line,
});
/** An item resolved for one reader. Assistants are not among them: they come from `EntranceAssistants`. */
export const EntranceReadItemSchema = Type.Union([
  EntranceReadViewItemSchema,
  EntranceReadFigureItemSchema,
  EntranceReadActionItemSchema,
  EntranceReadLinkItemSchema,
]);
export type EntranceReadItem = Static<typeof EntranceReadItemSchema>;
export const EntranceReadSectionSchema = object(
  {
    key,
    heading: Type.String(),
    line: Type.Optional(Type.String()),
    items: Type.Array(EntranceReadItemSchema, { maxItems: ENTRANCE_SECTION_ITEMS_MAX }),
  },
  'A section with what in it resolves for the reader. A section where nothing resolves is left out, unless it holds an assistant: then it is here with what else it has, and the page draws it once it has an item to draw.',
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
});
export type EntranceReading = Static<typeof EntranceReadingSchema>;
/** `GET /api/entrances`: the published entrances the reader may read, by name, for where entrances are reached from. */
export const EntranceListingSchema = object({
  entrances: Type.Array(object({ slug: EntranceSlugSchema, name: Type.String(), line: Type.Optional(Type.String()) })),
});
export type EntranceListing = Static<typeof EntranceListingSchema>;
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
/** One row of Administration › Ingångar: the draft's name, line and views, what it holds, and who keeps it. */
export const EntranceAdminRowSchema = object({
  ...record,
  name: Type.String(),
  line: Type.Optional(Type.String()),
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
 * others: it was placed by someone who may use it.
 */
export const EntranceItemCheckSchema = object({
  resolves: Type.Boolean(),
  name: Type.Optional(Type.String()),
  source: Type.Optional(Type.String()),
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
 * assistant, "Avgörs i Eneo". A sum, never who. Left out where it is not yet counted.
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
]);
export type EntranceOffer = Static<typeof EntranceOfferSchema>;
/**
 * `GET /api/admin/entrances/<slug>/offers`: everything the editor may place, the catalogue's answer for them as the
 * person they are, so an entrance cannot be used to learn what exists (the system design, section 7).
 */
export const EntranceOffersSchema = object({ offers: Type.Array(EntranceOfferSchema) });
export type EntranceOffers = Static<typeof EntranceOffersSchema>;

// --- What an editor sends -----------------------------------------------------------------------------------------

/** `POST /api/admin/entrances`: a new entrance, with no view yet and nobody but `admin.entrances` to keep it. */
export const EntranceCreateInput = object({
  slug: EntranceSlugSchema,
  name: text(ENTRANCE_NAME_MAX, "Swedish. The entrance's name."),
});
export type EntranceCreateInputType = Static<typeof EntranceCreateInput>;
const revision = Type.Integer({ minimum: 1, description: "The draft's revision the change was made against." });
/** `PUT /api/admin/entrances/<slug>/draft`: the whole draft, as the editor has it now. */
export const EntranceChangeInput = object({ revision, document: EntranceDocumentSchema });
export type EntranceChangeInputType = Static<typeof EntranceChangeInput>;
/** `POST /api/admin/entrances/<slug>/publish`: the draft revision the editor publishes, which must still be the draft. */
export const EntrancePublishInput = object({ revision });
export type EntrancePublishInputType = Static<typeof EntrancePublishInput>;
/** `PUT /api/admin/entrances/<slug>/editors`: who keeps the entrance, and whether publishing is kept to fewer. */
export const EntranceEditorsInput = object({ editors: ConnectorAudienceSchema, publishKept: Type.Boolean() });
export type EntranceEditorsInputType = Static<typeof EntranceEditorsInput>;
