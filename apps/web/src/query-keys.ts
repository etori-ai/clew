/**
 * Every key in the browser cache (D33). `queries.ts` builds the reads on these; `thread-cache.ts` writes and invalidates
 * by them, so the two can never drift apart. This file imports nothing: a unit test loads it on its own.
 */
export const keys = {
  threads: ['threads'] as const,
  /** Alla samtal's pages (WD-L1), apart from the stream: every conversation, the latest activity first. */
  conversations: ['conversations'] as const,
  /** A correction's execution (D45) on a review, read again when the change stream says it moved (WD-L8). */
  correction: (id: string) => ['correction', id] as const,
  inviteePhotos: (id: string, version: string) => ['thread', id, 'invitee-photos', version] as const,
  thread: (id: string) => ['thread', id] as const,
  /** Every item read on its own (`thread`), as one prefix. */
  anyThread: ['thread'] as const,
  /** A work item's Händelser (D112 item 4), read again whenever the item changes (`version` is its `updatedAt`). */
  itemEvents: (id: string, version: string) => ['item-events', id, version] as const,
  areas: ['areas'] as const,
  today: ['today'] as const,
  attention: ['attention'] as const,
  assistant: ['assistant'] as const,
  /**
   * Working material (D176 item 5): whether the person may hand in a file, what one conversation's holds now, and what a
   * space holds before a conversation knows it (a question not sent yet).
   */
  material: {
    offer: ['material', 'offer'] as const,
    conversation: (id: string) => ['material', 'conversation', id] as const,
    space: (space: string) => ['material', 'space', space] as const,
  },
  handoverAssistants: ['assistant', 'handover'] as const,
  /**
   * The assistant's own data in Clew, which is the person's (D176 items 8 and 9): their active reminders and their notes,
   * read where an answer says it set or wrote one, and again after a turn and after one is taken away.
   */
  assistantOwn: ['assistant', 'own'] as const,
  /**
   * What the assistant did for the person without their press (D176 items 8 and 9), Aktivitet's pages, the newest first:
   * read again from the first after a turn, which may have added to it.
   */
  mandates: ['assistant', 'mandates'] as const,
  assistantActivity: ['assistant', 'activity'] as const,
  /** What the assistant may fill in for what stands open (D138 item 7): the chip's ref and the thing as stable JSON. */
  assistantReach: (beside: string | null, thing: string | null) => ['assistant', 'reach', beside, thing] as const,
  /** The prefix of every loaded week; invalidated when a thread with proposals changes. */
  calendarAll: ['calendar'] as const,
  calendar: (week: string) => ['calendar', week] as const,
  members: ['calendar-members'] as const,
  rooms: ['calendar-rooms'] as const,
  /** Who is free at a time being booked: asked again for every time, guest list and room the form holds. */
  availability: (input: unknown) => ['calendar-availability', input] as const,
  snoozePresets: ['snooze-presets'] as const,
  verbsAll: ['verbs'] as const,
  verbs: (threadId: string) => ['verbs', threadId] as const,
  viewAll: ['view'] as const,
  document: (request: unknown) => ['document', request] as const,
  previewAll: ['preview'] as const,
  view: (capability: string, input: string | null) => ['view', capability, input] as const,
  /** Every input of one read: what an action about one of its records changes (D137). */
  viewRead: (capability: string) => ['view', capability] as const,
  /**
   * The actions about one record (D137): the record by its read and its input as `recordInputJson` writes it, so the
   * record's page and an assistant's draft about it share the one answer.
   */
  records: {
    actions: (read: string, input: string) => ['records', read, input, 'actions'] as const,
  },
  /**
   * A tool's page (D179): its declaration and a document of a run's result. Under `tool`, which a change notice never
   * reads again (`thread-cache.ts`): the page holds what the person filled in against the form it drew.
   */
  tools: {
    page: (connector: string, tool: string) => ['tool', 'page', connector, tool] as const,
    document: (request: unknown) => ['tool', 'document', request] as const,
  },
  /** The actions that stand by themselves, about nobody, which the reader may start (`GET /api/actions`). */
  standaloneActions: ['actions', 'standalone'] as const,
  /**
   * Audience entrances as a reader has them (D178): the published ones the reader may read, and one entrance with what is
   * read after its first answer under it, one figure's value at a time and the assistants the reader may ask.
   */
  entrances: {
    all: ['entrances'] as const,
    list: ['entrances', 'list'] as const,
    /** Every published entrance for the person, Ingångar's page (2026-12-05). */
    overview: ['entrances', 'overview'] as const,
    one: (slug: string) => ['entrances', 'one', slug] as const,
    figure: (slug: string, key: string) => ['entrances', 'one', slug, 'figure', key] as const,
    assistants: (slug: string) => ['entrances', 'one', slug, 'assistants'] as const,
    tools: (slug: string) => ['entrances', 'one', slug, 'tools'] as const,
    page: (slug: string, page: string) => ['entrances', 'one', slug, 'pages', page] as const,
    /** The person's stars ("Mina verktyg" on Start), each resolved for them now. */
    favourites: ['entrances', 'favourites'] as const,
    /** Its starred assistants and tools, resolved by asking their sources, which may take a few seconds. */
    favouriteSources: ['entrances', 'favourite-sources'] as const,
  },
  /**
   * The action dialog's reads (D112 item 10): what an action would write for exactly these rows and answers, and the
   * free times and the day for a meeting ask. Reads, never cached across an item's change (`version` is its `updatedAt`).
   */
  actionEffect: (threadId: string, actionId: string, version: string, refs: readonly string[], values: object) =>
    ['action-effect', threadId, actionId, version, refs, values] as const,
  meetingTimes: (capability: string, property: string, before: string | null, date: string | null) =>
    ['meeting-times', capability, property, before, date] as const,
  /** One item's document in the review flow (D70), kept for the visit: the source's document does not change under the person. */
  preview: (threadId: string, ref: string, revision?: string) => ['preview', threadId, ref, revision ?? null] as const,
  /** The manifest reference (D60): public, the same for everyone, kept for the visit. */
  manifestReference: ['protocol', 'manifest-reference'] as const,
  /** The shared header (D88): the person's, kept for the visit. */
  header: ['header'] as const,
  /** The news from every news source the person may read (D112, amended 2026-11-11), Hem's "Nyheter". */
  news: ['news'] as const,
  /** The year plan (D168): what is on today for the person, and their year. Both under `yearPlanAll`. */
  yearPlanAll: ['year-plan'] as const,
  yearPlanNow: ['year-plan', 'now'] as const,
  yearPlanYear: ['year-plan', 'year'] as const,
  /** Personal (D94): the manager's units and their people. */
  staff: ['staff'] as const,
  organisation: {
    overview: ['organisation'] as const,
    unit: (id: string) => ['organisation', 'unit', id] as const,
    reporting: ['organisation', 'reporting'] as const,
  },
  /**
   * Entities (D97, D161): the list per kind and, under it, the list as a selection narrowed it; one source's rows for
   * the entities a page draws; a lens as numbers; the entity a lens's row is about; one opened entity and one source's
   * section on it. A selection's words are in its key, which is held in memory alone and never written anywhere.
   */
  entities: {
    all: ['entities'] as const,
    list: (kind: string) => ['entities', kind, 'list'] as const,
    pages: (kind: string, select: unknown) => ['entities', kind, 'list', 'pages', select] as const,
    rows: (kind: string, capability: string, entityKeys: readonly string[]) =>
      ['entities', kind, 'rows', capability, entityKeys] as const,
    summary: (kind: string, capability: string, group: string | null, people: number) =>
      ['entities', kind, 'summary', capability, group, people] as const,
    match: (kind: string, capability: string, fields: unknown) =>
      ['entities', kind, 'match', capability, fields] as const,
    detail: (kind: string, key: string) => ['entities', kind, 'detail', key] as const,
    section: (kind: string, key: string, capability: string) =>
      ['entities', kind, 'detail', key, 'section', capability] as const,
    /** The names of a list's subjects, by the distinct subjects asked (`<kind>:<key>`), in order. */
    names: (subjects: readonly string[]) => ['entities', 'names', subjects] as const,
  },
  /** Kompetens (D108): the catalogue a certificate is registered from, and the administrator's whole catalogue. */
  competenceTypes: ['competence', 'types'] as const,
  competenceCatalogue: ['competence', 'catalogue'] as const,
  /** What merging one type into another would move (D108 item 2), per pair. */
  competenceMergePreview: (from: string, into: string) => ['competence', 'merge', from, into] as const,
  /** Administration › Kompetens › Källor (D108 item 9). */
  competenceSources: ['competence', 'sources'] as const,
  /** Administration › Kompetens › Krav (D108 item 6): the requirements and the share targets. */
  competenceRequirements: ['competence', 'requirements'] as const,
  competenceShareTargets: ['competence', 'share-targets'] as const,
  /** The manager's matrix (D108 item 11), per set of columns. */
  competenceMatrix: (by: string | null, part: number | null) => ['competence', 'matrix', by, part] as const,
  /** The reader's own registrations that wait for a decision (D108 item 7), and one a manager decides. */
  competenceOwn: ['competence', 'own'] as const,
  competenceOwnTypes: ['competence', 'own', 'types'] as const,
  competenceApproval: (holdingId: string) => ['competence', 'approval', holdingId] as const,
  /** A report's skill as the manager confirms its level (D120). */
  competenceSkill: (holdingId: string) => ['competence', 'skill', holdingId] as const,
  /**
   * Kompetenssökning (D121): what the page narrows by (the relation's probe), and one page of a search. The search is
   * outside `competenceAll`, so a change elsewhere in the module never reads it again on its own: every read of it is
   * logged, and one is made only when the reader asks.
   */
  competenceSearchOptions: ['competence', 'search-options'] as const,
  competenceSearch: (body: { typeIds: readonly string[]; [part: string]: unknown }) =>
    ['competence-search', body] as const,
  /** The catalogue's types an address names, by id (the search's field labels them before its answer): no log. */
  competenceTypesNamed: (ids: readonly string[]) => ['competence', 'types-named', ids] as const,
  competenceAll: ['competence'] as const,
  /** The follow-up dialogue (D118): one unit's dialogue. */
  dialogue: {
    all: ['dialogue'] as const,
    unit: (unitId: string) => ['dialogue', 'unit', unitId] as const,
  },
  /**
   * Introduktion och avslut (D124): the reader's list (which the rail's row is drawn from, item 12) and the suggestions,
   * one person's plans, one plan and the administrator's layers, under `all`, so a write reads the module again at once;
   * and what starting a plan would make, per body, outside it, so the start itself does not read the preview again on
   * its way out.
   */
  boarding: {
    all: ['boarding'] as const,
    plans: ['boarding', 'plans'] as const,
    suggestions: ['boarding', 'suggestions'] as const,
    person: (personId: string) => ['boarding', 'person', personId] as const,
    plan: (planId: string) => ['boarding', 'plan', planId] as const,
    preview: (body: object) => ['boarding-preview', body] as const,
    layers: ['boarding', 'layers'] as const,
  },
  /** Utvecklingssamtal (D96): the round, and action points per reader (`null`) or per person (their user name, else id). */
  talks: {
    all: ['talks'] as const,
    round: ['talks', 'round'] as const,
    commitmentsAll: ['talks', 'commitments'] as const,
    commitments: (person?: string) => ['talks', 'commitments', person ?? null] as const,
  },
  admin: {
    all: ['admin'] as const,
    connectors: ['admin', 'connectors'] as const,
    connector: (id: string) => ['admin', 'connector', id] as const,
    units: ['admin', 'units'] as const,
    groups: ['admin', 'groups'] as const,
    users: ['admin', 'users'] as const,
    /** Under `users`, so what invalidates the overview also invalidates every page of the people (D100). */
    usersPage: (query: object) => ['admin', 'users', 'page', query] as const,
    organisation: ['admin', 'organisation'] as const,
    organisationReporting: ['admin', 'organisation', 'reporting'] as const,
    organisationUnit: (unitId: string) => ['admin', 'organisation', 'unit', unitId] as const,
    appearance: ['admin', 'appearance'] as const,
    yearPlan: ['admin', 'year-plan'] as const,
    yearPlanPreview: (today: string, unitId: string | null) =>
      ['admin', 'year-plan', 'preview', today, unitId] as const,
    /**
     * Ingångar (D178): the list of the entrances the person keeps (which the rail's row is drawn from for an editor who
     * holds no capability), one entrance's draft by its address name, and what the editor may place in it.
     */
    entrances: ['admin', 'entrances'] as const,
    entranceList: ['admin', 'entrances', 'list'] as const,
    entrance: (slug: string) => ['admin', 'entrances', 'one', slug] as const,
    entranceOffers: (slug: string, id: string | undefined, audience: object | undefined) =>
      ['admin', 'entrances', 'offers', slug, id, audience] as const,
    preview: (id: string, role: string) => ['admin', 'preview', id, role] as const,
    models: ['admin', 'models'] as const,
    model: (id: string) => ['admin', 'model', id] as const,
    provider: (id: string) => ['admin', 'provider', id] as const,
    listed: (id: string) => ['admin', 'listed', id] as const,
  },
};
