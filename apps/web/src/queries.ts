import { infiniteQueryOptions, keepPreviousData, queryOptions } from '@tanstack/react-query';
import { cardDecisionVersion, type Thread } from '@clew/contracts';
import type {
  AskValues,
  AssistantReachInput,
  AvailabilityInput,
  BoardingStartBody,
  CompetenceMatrixInput,
  CompetenceSearchBody,
  Role,
  DocumentRequest,
  EntityKind,
  EntitySelect,
  OrganisationDirectoryUnit,
  OrganisationOverview,
  OrganisationUnitPeople,
  OrganisationUnitSummary,
  Subject,
  UsersAdminQueryType,
  YearPlanPreviewInput,
} from '@clew/contracts';
import type { EntranceAdminView } from '@clew/contracts/entrances';
import { api, type ToolDocumentRequest } from './api';
import { LOGGED_READ, isLoggedView } from './logged-reads';
import { keys } from './query-keys';
import { unlessRefused } from './query-policy';
import { recordInputJson } from './record-actions';

/**
 * Every read the browser makes, as query options (D33): the key from `query-keys.ts`, the call from `api.ts`, and the
 * one policy that differs from the client's defaults. A screen spreads these into `useQuery`; a mutation that returns a
 * Thread writes the cache through `thread-cache.ts` instead of reloading a page.
 */
export const threadsQuery = queryOptions({ queryKey: keys.threads, queryFn: () => api.threads() });
export const inviteePhotosQuery = (id: string, version: string) =>
  queryOptions({ queryKey: keys.inviteePhotos(id, version), queryFn: () => api.inviteePhotos(id) });
export const threadQuery = (id: string) => queryOptions({ queryKey: keys.thread(id), queryFn: () => api.thread(id) });
/**
 * Alla samtal (WD-L1): the person's conversations a page at a time, the latest activity first, each page from where
 * the last one ended. A change notice reads the pages already loaded again, from the first.
 */
export const conversationsQuery = infiniteQueryOptions({
  queryKey: keys.conversations,
  queryFn: ({ pageParam }) => api.conversations(pageParam),
  initialPageParam: null as string | null,
  getNextPageParam: page => page.next,
});
/**
 * A correction's execution (D45) while the review waits for the source (WD-L8). Nothing polls it: the execution's row
 * moves the person's change revision when its state changes, and the notice reads it again (D33, D46).
 */
export const correctionQuery = (id: string) =>
  queryOptions({ queryKey: keys.correction(id), queryFn: () => api.correctionExecution(id) });
/** What happened to a work item (D112 item 4); keyed by the item's version, so a change to the item reads it again. */
export const itemEventsQuery = (id: string, version: string) =>
  queryOptions({ queryKey: keys.itemEvents(id, version), queryFn: () => api.itemEvents(id), retry: false });
/**
 * "Det här händer" in the action dialog (D112 item 10): the effect read for exactly the rows and answers the dialog holds,
 * read again whenever they change. Not retried: a refusal is the person's to read, and Försök igen asks again.
 */
export const actionEffectQuery = (
  thread: Pick<Thread, 'id' | 'updatedAt' | 'decisionRevision'>,
  actionId: string,
  refs: readonly string[] | undefined,
  values: AskValues,
) =>
  queryOptions({
    queryKey: keys.actionEffect(thread.id, actionId, cardDecisionVersion(thread), refs ?? [], values),
    queryFn: () => api.effect(thread.id, actionId, refs ? [...refs] : undefined, values),
    retry: false,
    staleTime: 0,
  });
/** A meeting ask's free times and, with `date`, the person's own day (D112 item 10). Not retried; without a calendar it answers no times. */
export const meetingTimesQuery = (capability: string, property: string, before: string | null, date: string | null) =>
  queryOptions({
    queryKey: keys.meetingTimes(capability, property, before, date),
    queryFn: () => api.meetingTimes(capability, property, { ...(before ? { before } : {}), ...(date ? { date } : {}) }),
    retry: false,
  });
export const areasQuery = queryOptions({ queryKey: keys.areas, queryFn: () => api.areas() });
/** Personal (D94): the people on the units the manager manages; a 403 is the page's own state, not retried. */
export const staffQuery = queryOptions({ queryKey: keys.staff, queryFn: () => api.staff(), retry: false });
/**
 * Entities (D97). Not retried: a refusal or a missing entity is the page's own state. A source's rows and a section are
 * read live and never kept past the visit's default; a source that did not answer comes back as a `status`, not an error.
 */
export const entityListQuery = (kind: EntityKind) =>
  queryOptions({ queryKey: keys.entities.list(kind), queryFn: () => api.entities.list(kind), retry: false });
/**
 * The list as a selection narrowed it (D161): a page of each group, searched and ordered on the server over everybody.
 * The page that draws it keeps the answer before on the screen while this one is on its way (`staff.tsx`).
 */
export const entityPagesQuery = (kind: EntityKind, select: EntitySelect) => {
  // A selection that narrows nothing is the list as every other page reads it (`entityListQuery`): one answer, kept once.
  const narrows = Object.keys(select).length > 0;
  return queryOptions({
    queryKey: narrows ? keys.entities.pages(kind, select) : keys.entities.list(kind),
    queryFn: () => api.entities.list(kind, narrows ? select : undefined),
    retry: false,
  });
};
/** One source about the entities a page draws, by Clew's key (D161). */
export const entityRowsQuery = (kind: EntityKind, capability: string, entityKeys: readonly string[]) =>
  queryOptions({
    queryKey: keys.entities.rows(kind, capability, entityKeys),
    queryFn: () => api.entities.rows(kind, capability, entityKeys),
    retry: false,
  });
/** A lens over everybody of the list, or of one group, as numbers (D161): a key figure and a tab's count. */
export const entitySummaryQuery = (kind: EntityKind, capability: string, people: number, group?: string) =>
  queryOptions({
    queryKey: keys.entities.summary(kind, capability, group ?? null, people),
    queryFn: () => api.entities.summary(kind, capability, group),
    retry: false,
  });
/** The entity of the reader's list whose row in a lens holds these values (D161). */
export const entityMatchQuery = (kind: EntityKind, capability: string, fields: Record<string, string>) =>
  queryOptions({
    queryKey: keys.entities.match(kind, capability, fields),
    queryFn: () => api.entities.match(kind, capability, fields),
    retry: false,
  });
export const entityDetailQuery = (kind: EntityKind, key: string) =>
  queryOptions({
    queryKey: keys.entities.detail(kind, key),
    queryFn: () => api.entities.detail(kind, key),
    retry: false,
  });
export const entitySectionQuery = (kind: EntityKind, key: string, capability: string) =>
  queryOptions({
    queryKey: keys.entities.section(kind, key, capability),
    queryFn: () => api.entities.section(kind, key, capability),
    retry: false,
  });
/** The names of a list's subjects, one read for at most `ENTITY_NAMES_MAX` (`useSubjectNames`); kept five minutes. */
export const entityNamesQuery = (subjects: readonly Subject[]) =>
  queryOptions({
    queryKey: keys.entities.names(subjects.map(s => `${s.entity}:${s.key}`)),
    queryFn: () => api.entities.names(subjects),
    staleTime: 5 * 60_000,
    retry: false,
  });
/**
 * The actions about one record that the reader may take (D137): on the record's page under its title, and for an
 * assistant's draft about it. Not retried: a read the reader may not make, or a record they cannot read, answers 404,
 * and then there are no actions to draw.
 */
export const recordActionsQuery = (read: string, input: Record<string, unknown>) =>
  queryOptions({
    queryKey: keys.records.actions(read, recordInputJson(input)),
    queryFn: () => api.records.actions(read, input),
    retry: false,
  });
/**
 * The actions that stand by themselves, about nobody, which the reader may start now (the system design for entrances,
 * section 3), each with what it asks: what an entrance's card opens the action dialog with.
 */
export const standaloneActionsQuery = queryOptions({
  queryKey: keys.standaloneActions,
  queryFn: () => api.actions.list(),
});
/**
 * Audience entrances (D178): the published ones the reader may read, by name (what a page opened from one names its way
 * back by), and one entrance resolved for the reader. An entrance the reader may not read answers 404, the page's own
 * "finns inte", the same for one outside its audience, one not published and one nobody made.
 */
export const entrancesQuery = queryOptions({ queryKey: keys.entrances.list, queryFn: () => api.entrances.list() });
/** Every published entrance, for everyone signed in (Ingångar, the product owner 2026-12-05), and what the person has. */
export const entrancesOverviewQuery = queryOptions({
  queryKey: keys.entrances.overview,
  queryFn: () => api.entrances.overview(),
});
export const entranceQuery = (slug: string) =>
  queryOptions({ queryKey: keys.entrances.one(slug), queryFn: () => api.entrances.read(slug) });
/**
 * One guidance page of an entrance (D178 item 8), the published page resolved for the reader: its blocks, the entrance
 * as its way back and the entrance's pages. The same 404 as the entrance's for a page the reader may not read.
 */
export const entrancePageQuery = (slug: string, page: string) =>
  queryOptions({ queryKey: keys.entrances.page(slug, page), queryFn: () => api.entrances.page(slug, page) });
/**
 * The person's stars, "Mina verktyg" on Start: each starred thing resolved for them now, in the order starred, as the
 * card its entrance draws. A star changed on a page is drawn in this cache before the server answers (`favourites.ts`).
 */
export const favouritesQuery = queryOptions({
  queryKey: keys.entrances.favourites,
  queryFn: () => api.favourites.list(),
});
/**
 * The person's starred assistants and tools resolved by asking their sources (`GET /api/favourites/sources`), read only
 * where the first answer left one pending, so Start never waits on a slow source for the rest.
 */
export const favouriteSourcesQuery = queryOptions({
  queryKey: keys.entrances.favouriteSources,
  queryFn: () => api.favourites.sources(),
});
/**
 * The longest a placed figure's read is waited for (the system design for entrances, section 6). The server gives every
 * figure's system two seconds and answers a silent one as `unavailable`; this bounds a read that never comes back at
 * all, so a row of figures, drawn once when every figure in it has answered, is never held for good: a read that ends
 * here is a system that does not answer ("Svarar inte").
 */
export const ENTRANCE_FIGURE_BOUND_MS = 5_000;
/**
 * The longest the entrance's assistants are waited for before its sections are drawn without them. The server asks each
 * source within four seconds and keeps the answer for two minutes.
 */
export const ENTRANCE_ASSISTANTS_BOUND_MS = 6_000;
/** A query's own abort (it is let go of) and the bound, whichever comes first. */
const bounded = (signal: AbortSignal, ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
/**
 * One placed figure's value, read after the entrance's first answer, one request per figure (the system design for
 * entrances, section 6): a system that is slow or does not answer costs its own tile and never the page. Not retried, as
 * Hem's extras are not, and bounded (`ENTRANCE_FIGURE_BOUND_MS`): the tile then says that the system does not answer.
 */
export const entranceFigureQuery = (slug: string, key: string) =>
  queryOptions({
    queryKey: keys.entrances.figure(slug, key),
    queryFn: ({ signal }) => api.entrances.figure(slug, key, bounded(signal, ENTRANCE_FIGURE_BOUND_MS)),
    retry: false,
  });
/**
 * The entrance's assistants the reader may ask (D128), asked of their sources after the first answer; the server keeps
 * the answer for a short time. Not retried, and bounded (`ENTRANCE_ASSISTANTS_BOUND_MS`): an assistant that cannot be
 * listed now is simply not drawn.
 */
export const entranceAssistantsQuery = (slug: string) =>
  queryOptions({
    queryKey: keys.entrances.assistants(slug),
    queryFn: ({ signal }) => api.entrances.assistants(slug, bounded(signal, ENTRANCE_ASSISTANTS_BOUND_MS)),
    retry: false,
  });
/**
 * The entrance's tools the reader may run (D179 item 2), each checked with its declaration as the reader after the first
 * answer, as the assistants are and within the same bound: a tool that cannot be checked now is simply not drawn.
 */
export const entranceToolsQuery = (slug: string) =>
  queryOptions({
    queryKey: keys.entrances.tools(slug),
    queryFn: ({ signal }) => api.entrances.tools(slug, bounded(signal, ENTRANCE_ASSISTANTS_BOUND_MS)),
    retry: false,
  });
/**
 * What a tool's page reads (D179, D175 item 9): kept for the page and no longer. Each is let go of the moment its page
 * is (`gcTime: 0`), is never read again behind the person's back (no window focus, no reconnection, no change notice:
 * `thread-cache` leaves the `tool` keys alone), and is not retried. The declaration is the form the person fills in, so
 * it does not change under them: a tool published again since is said by the start's 409. A run's state and result are
 * held by the page itself, never in this cache.
 */
const TOOL_READ = {
  gcTime: 0,
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const;
/** A tool's declaration as the person may run it, and its system's name; 404 for one they may not run. */
export const toolPageQuery = (connector: string, tool: string) =>
  queryOptions({
    queryKey: keys.tools.page(connector, tool),
    queryFn: () => api.tools.page(connector, tool),
    ...TOOL_READ,
  });
/** A document of a run's result, its bytes, held only while the result is on the page (D179 items 9 and 10). */
export const toolDocumentQuery = (request: ToolDocumentRequest) =>
  queryOptions({
    queryKey: keys.tools.document(request),
    queryFn: ({ signal }) => api.tools.document(request, signal),
    ...TOOL_READ,
  });
/**
 * Utvecklingssamtal (D96): the round, and action points. `null` means the person has no talks system (the capability is
 * refused, not offered): nothing to show and no error. Any other failure stays an error the page shows with Försök igen.
 * Not retried, as the staff and errand reads are not.
 */
export const talksQuery = queryOptions({
  queryKey: keys.talks.round,
  queryFn: () => unlessRefused(api.talks.round()),
  retry: false,
});
/** Without `person`: the reader's own action points and those about the reader (Hem). With it: one employee's (the drawer on Personal), by `userName ?? id`. */
export const commitmentsQuery = (person?: string) =>
  queryOptions({
    queryKey: keys.talks.commitments(person),
    queryFn: () => unlessRefused(api.talks.commitments(person)),
    retry: false,
  });
/**
 * One unit's follow-up dialogue (D118). `null` when the module is switched off for the person or the unit is not one
 * they follow up: the drawer then says the dialogue is not there. Any other failure is an error with Försök igen.
 */
export const dialogueQuery = (unitId: string) =>
  queryOptions({
    queryKey: keys.dialogue.unit(unitId),
    queryFn: () => unlessRefused(api.dialogue.unit(unitId)),
    retry: false,
  });
/**
 * Kompetens (D108): the types a certificate can be registered for. `null` when the module is switched off for the
 * person or they may not register: nothing is offered then, and it is no error. Not retried.
 */
export const competenceTypesQuery = queryOptions({
  queryKey: keys.competenceTypes,
  queryFn: () => unlessRefused(api.competence.types()),
  retry: false,
});
/** The day and the model's status are extras on the page: a failure is tolerated, never retried, never shown as the page's error. */
export const todayQuery = queryOptions({ queryKey: keys.today, queryFn: () => api.today(), retry: false });
export const attentionQuery = queryOptions({ queryKey: keys.attention, queryFn: () => api.attention() });
export const assistantQuery = queryOptions({
  queryKey: keys.assistant,
  queryFn: () => api.assistantStatus(),
  retry: false,
});
/**
 * What the assistant may fill in for what stands open (D138 item 7), said in the pane before anything is asked: an extra
 * of the pane, never retried and never its error. `thing` is the thing as stable JSON, its part of the key.
 */
export const assistantReachQuery = (input: AssistantReachInput, thing: string | null) =>
  queryOptions({
    queryKey: keys.assistantReach(input.beside ?? null, thing),
    queryFn: async () => (await api.assistantReach(input)).prepares,
    retry: false,
  });
/** The assistants of other systems the person may hand a conversation to: asked of every source, so kept a while. */
export const handoverAssistantsQuery = queryOptions({
  queryKey: keys.handoverAssistants,
  queryFn: async () => (await api.handoverAssistants()).assistants,
  retry: false,
  staleTime: 5 * 60_000,
});
/**
 * The person's active reminders, standing tasks and notes that the assistant keeps, and whether it may keep new notes
 * (D176 items 8 and 9): read where an answer says it set or wrote one, so its receipt can say whether that still stands
 * and offer Ångra while it does, and on Min AI's Uppdrag and Minne, which list them.
 */
export const assistantOwnQuery = queryOptions({
  queryKey: keys.assistantOwn,
  queryFn: () => api.assistantOwn.read(),
});
/** Aktivitet (D176 items 8 to 10): what the assistant did for the person, a page of the server's at a time. */
export const mandatesQuery = queryOptions({
  queryKey: keys.mandates,
  queryFn: api.assistantOwn.mandates,
  staleTime: 0,
});
export const assistantActivityQuery = infiniteQueryOptions({
  queryKey: keys.assistantActivity,
  queryFn: ({ pageParam }) => api.assistantOwn.activity(pageParam),
  initialPageParam: null as string | null,
  getNextPageParam: page => page.next,
});
/**
 * Whether the person may hand the assistant a file, and which (D176 item 5): null when there is no workbench for them,
 * and then nothing about files is drawn. It changes only with the installation, so it is kept a while; a failure to
 * read it draws nothing either.
 */
export const materialOfferQuery = queryOptions({
  queryKey: keys.material.offer,
  queryFn: async () => (await api.material.offer()).offer ?? null,
  staleTime: 5 * 60_000,
});
/**
 * A conversation's working material now (D176 item 5), with what its messages refer to that is gone: null when it has
 * none. Read again after a turn, a file handed in and an item taken away; a failure is said in the box's drawer and
 * never stops the conversation.
 */
export const conversationMaterialQuery = (id: string) =>
  queryOptions({
    queryKey: keys.material.conversation(id),
    queryFn: async () => (await api.material.ofConversation(id)).material ?? null,
  });
/** What a space holds before a conversation knows it: the files handed in for a question not sent yet. */
export const spaceMaterialQuery = (space: string) =>
  queryOptions({ queryKey: keys.material.space(space), queryFn: () => api.material.space(space) });
export const calendarWeekQuery = (week: string) =>
  queryOptions({ queryKey: keys.calendar(week), queryFn: () => api.calendar(week) });
export const membersQuery = queryOptions({
  queryKey: keys.members,
  queryFn: () => api.members(),
  staleTime: 5 * 60_000,
});
export const roomsQuery = queryOptions({ queryKey: keys.rooms, queryFn: () => api.rooms(), staleTime: 5 * 60_000 });
/**
 * Who is free at the time a booking form holds (Kalender's "Ny bokning"): read by itself as the time, the guests or the
 * room change, and kept only briefly, since other people's calendars move.
 */
export const availabilityQuery = (input: AvailabilityInput | null) =>
  queryOptions({
    queryKey: keys.availability(input),
    queryFn: () => api.availability(input!),
    enabled: input !== null,
    staleTime: 30_000,
    retry: false,
  });
/** The picker's rows (D29), read once a minute for the whole page so every card shows the same times. */
export const snoozePresetsQuery = queryOptions({
  queryKey: keys.snoozePresets,
  queryFn: () => api.snoozePresets(),
  staleTime: 60_000,
});
export const verbsQuery = (threadId: string) =>
  queryOptions({ queryKey: keys.verbs(threadId), queryFn: () => api.verbs(threadId) });

const parseInput = (json: string | null): unknown => {
  if (!json) return undefined;
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
};
/** A view in the panel, addressed by `open` and `open-input` in the address of the page it is beside (D50). */
export const viewQuery = (capability: string, inputJson: string | null) =>
  queryOptions({
    queryKey: keys.view(capability, inputJson),
    queryFn: () => api.capability(capability, parseInput(inputJson)),
    // One person's holdings opened by someone else is logged on the server (D121 item 5): read when asked, no more.
    ...(isLoggedView(capability, inputJson) ? LOGGED_READ : {}),
  });
/**
 * A card action opened as a view (`open-card` and `open-action` in the address). The call is a POST, so it is de-duplicated, never retried
 * and never refetched on its own: within the session a revisit replays the answer, which is right for a read action.
 */
/** One item's document for the review flow (D70): read once per visit, never retried on its own (the dialog offers Försök igen). */
export const previewQuery = (threadId: string, ref: string, revision?: string) =>
  queryOptions({
    queryKey: keys.preview(threadId, ref, revision),
    queryFn: () => api.preview(threadId, ref),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
/** Original bytes live only while open. Every mount and retry rechecks current access and the exact revision. */
export const documentQuery = (request: DocumentRequest) =>
  queryOptions({
    queryKey: keys.document(request),
    queryFn: ({ signal }) => api.document(request, signal),
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Hem's "Årshjulet" and the year's page (D168): what the year plan holds for the person. Everyone may ask, and someone
 * it is not for is answered with nothing; a failed read leaves Hem without the block, so it is not retried there.
 */
export const yearPlanNowQuery = queryOptions({
  queryKey: keys.yearPlanNow,
  queryFn: () => api.yearPlan.now(),
  retry: false,
});
export const yearPlanYearQuery = queryOptions({ queryKey: keys.yearPlanYear, queryFn: () => api.yearPlan.year() });

/** Administration (D23). The detail read keeps its 400 for the page to turn into "Anslutningen finns inte". */
/** The shared header (D88): what the person's header connector lists for them, read once per visit. */
export const headerQuery = queryOptions({ queryKey: keys.header, queryFn: () => api.header(), staleTime: Infinity });
/**
 * Hem's "Nyheter" (D112, amended 2026-11-11): the combined news list. `null` for a person with no news source, so Hem
 * draws no block and says nothing; not retried, as the errand and talks reads are not.
 */
export const newsQuery = queryOptions({
  queryKey: keys.news,
  queryFn: () => unlessRefused(api.news()),
  retry: false,
});
/**
 * Administration › Kompetens (D108): the whole catalogue, archived types included, for an administrator of it. A
 * refusal is the page's own state (the module is off, or the capability is missing), so it is not retried.
 */
export const competenceCatalogueQuery = queryOptions({
  queryKey: keys.competenceCatalogue,
  queryFn: () => api.competence.types(),
  retry: false,
});
/**
 * What merging one type into another would move (D108 item 2), read when the administrator has chosen the type to merge
 * into. A refusal (a type of another kind, an archived one) is said in the dialog, so it is not retried.
 */
export const competenceMergePreviewQuery = (from: string, into: string) =>
  queryOptions({
    queryKey: keys.competenceMergePreview(from, into),
    queryFn: () => api.competence.mergePreview(from, into),
    retry: false,
  });
/**
 * Administration › Kompetens › Källor (D108 item 9): the systems whose holdings are copied in, with their last read and
 * their types. Refused the same way as the catalogue, and not retried for the same reason.
 */
export const competenceSourcesQuery = queryOptions({
  queryKey: keys.competenceSources,
  queryFn: () => api.competence.sources(),
  retry: false,
});
/**
 * Administration › Kompetens › Krav (D108 item 6): the requirements on positions and units, with the positions and
 * units they can be set on, and the share targets. Refused the same way as the catalogue, and not retried.
 */
export const competenceRequirementsQuery = queryOptions({
  queryKey: keys.competenceRequirements,
  queryFn: () => api.competence.requirements(),
  retry: false,
});
export const competenceShareTargetsQuery = queryOptions({
  queryKey: keys.competenceShareTargets,
  queryFn: () => api.competence.shareTargets(),
  retry: false,
});
/**
 * The manager's matrix (D108 item 11) with the set of columns the address names. Refused to someone who manages nobody
 * and while the module is off, which is the page's own state, so not retried.
 */
export const competenceMatrixQuery = (input: CompetenceMatrixInput) =>
  queryOptions({
    queryKey: keys.competenceMatrix(input.by ?? null, input.part ?? null),
    queryFn: () => api.competence.matrix(input),
    retry: false,
    placeholderData: keepPreviousData,
  });
/**
 * Kompetenssökning (D121): what the page narrows by. Refused to anyone without the relation and while the module is off,
 * which is the page's own state, so not retried.
 */
export const competenceSearchOptionsQuery = queryOptions({
  queryKey: keys.competenceSearchOptions,
  queryFn: () => api.competence.searchOptions(),
  retry: false,
});
/**
 * One page of a search (D121 item 4), as the address names it. Every read of it writes a row of the read log on the
 * server, so it is read once per address the reader goes to: never again on its own when the tab is shown, the network
 * returns or something else changes. An address read in the last five minutes that the reader comes back to (Back,
 * Forward, a person's page and back) is shown as it was read, with no new read and no new row; after that it is read,
 * and logged, again. The page on screen stays while the next is read.
 */
export const competenceSearchQuery = (body: CompetenceSearchBody) =>
  queryOptions({
    queryKey: keys.competenceSearch(body),
    queryFn: () => api.competence.search(body),
    ...LOGGED_READ,
    gcTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
/**
 * The catalogue's types an address names, by id (D121 item 4): what the search's field names them with before the
 * search answers, and how the page tells an id the catalogue does not hold. The catalogue names nobody: not logged.
 */
export const competenceTypesNamedQuery = (ids: readonly string[]) =>
  queryOptions({
    queryKey: keys.competenceTypesNamed(ids),
    queryFn: () => api.competence.findTypes({ ids: [...ids] }),
    retry: false,
  });
/**
 * The reader's own registration (D108 item 7): whether anyone would decide it, and the ones that wait. `null` while the
 * module is off for the person, which the page says on its own. Not retried.
 */
export const competenceOwnQuery = queryOptions({
  queryKey: keys.competenceOwn,
  queryFn: () => unlessRefused(api.competence.own()),
  retry: false,
});
/** The types a person may register one of their own for (D108 item 7); `null` while the module is off for them. */
export const competenceOwnTypesQuery = queryOptions({
  queryKey: keys.competenceOwnTypes,
  queryFn: () => unlessRefused(api.competence.ownTypes()),
  retry: false,
});
/**
 * A registration of a report's own as the manager who decides it reads it (D108 item 7). A refusal (not theirs to
 * decide, or decided already) is the page's to say, so it is not retried.
 */
export const competenceApprovalQuery = (holdingId: string) =>
  queryOptions({
    queryKey: keys.competenceApproval(holdingId),
    queryFn: () => api.competence.approval(holdingId),
    retry: false,
  });
/**
 * A report's skill as the manager a person reports to confirms its level (D120 item 2). A refusal (not theirs to
 * confirm) is the page's to say, so it is not retried.
 */
export const competenceSkillQuery = (holdingId: string) =>
  queryOptions({
    queryKey: keys.competenceSkill(holdingId),
    queryFn: () => api.competence.skill(holdingId),
    retry: false,
  });
/**
 * Introduktion och avslut (D124 item 12): the reader's list, the plans they manage or hold and their own, and whether
 * they manage, from which the rail draws the place's row too. `null` while the module is off for the person: no row,
 * and the list's page says so. Not retried.
 */
export const boardingPlansQuery = queryOptions({
  queryKey: keys.boarding.plans,
  queryFn: () => unlessRefused(api.boarding.plans()),
  retry: false,
});
/** The reports Clew suggests an introduction for (D124 item 8), on the list's page; `null` while the module is off. */
export const boardingSuggestionsQuery = queryOptions({
  queryKey: keys.boarding.suggestions,
  queryFn: () => unlessRefused(api.boarding.suggestions()),
  retry: false,
});
/**
 * Introduktion och avslut (D124): one person's plans and one plan. A refusal (the module is off, a person or a plan the
 * reader may not see) is the page's own "finns inte", so neither is retried.
 */
export const boardingPersonQuery = (personId: string) =>
  queryOptions({
    queryKey: keys.boarding.person(personId),
    queryFn: () => api.boarding.person(personId),
    retry: false,
  });
export const boardingPlanQuery = (planId: string) =>
  queryOptions({
    queryKey: keys.boarding.plan(planId),
    queryFn: () => api.boarding.plan(planId),
    retry: false,
  });
/**
 * What starting a plan would make (the start dialog's last step), for exactly the body the dialog holds. A refusal is
 * the dialog's to place, so it is not retried; "Nästa" reads it afresh, and the step shows that answer without asking
 * again while it is a minute old.
 */
export const boardingPreviewQuery = (body: BoardingStartBody) =>
  queryOptions({
    queryKey: keys.boarding.preview(body),
    queryFn: () => api.boarding.preview(body),
    retry: false,
    staleTime: 60_000,
  });
/** Administration › Introduktion och avslut: the layers. A refusal is the page's own state, so it is not retried. */
export const boardingLayersQuery = queryOptions({
  queryKey: keys.boarding.layers,
  queryFn: () => api.boarding.layers(),
  retry: false,
});
export const organisationQueries = {
  overview: (admin: boolean) =>
    queryOptions({
      queryKey: admin ? keys.admin.organisation : keys.organisation.overview,
      queryFn: async (): Promise<{ units: OrganisationUnitSummary[]; diagnostics?: OrganisationOverview }> => {
        if (!admin) return api.organisation.overview();
        const diagnostics = await api.admin.organisation();
        return { units: diagnostics.units, diagnostics };
      },
    }),
  unit: (id: string, admin: boolean) =>
    queryOptions({
      queryKey: admin ? keys.admin.organisationUnit(id) : keys.organisation.unit(id),
      queryFn: (): Promise<OrganisationUnitPeople | OrganisationDirectoryUnit> =>
        admin ? api.admin.organisationUnit(id) : api.organisation.unit(id),
    }),
  /** Which units report into which: every reader has the units the directory pushed, the administrator all of them. */
  reporting: (admin: boolean) =>
    queryOptions({
      queryKey: admin ? keys.admin.organisationReporting : keys.organisation.reporting,
      queryFn: () => (admin ? api.admin.organisationReporting() : api.organisation.reporting()),
    }),
};
export const adminQueries = {
  connectors: queryOptions({ queryKey: keys.admin.connectors, queryFn: () => api.admin.connectors() }),
  units: queryOptions({ queryKey: keys.admin.units, queryFn: () => api.admin.units() }),
  groups: queryOptions({ queryKey: keys.admin.groups, queryFn: () => api.admin.groups() }),
  users: queryOptions({ queryKey: keys.admin.users, queryFn: () => api.admin.users() }),
  usersPage: (query: UsersAdminQueryType) =>
    queryOptions({ queryKey: keys.admin.usersPage(query), queryFn: () => api.admin.usersPage(query) }),
  appearance: queryOptions({ queryKey: keys.admin.appearance, queryFn: () => api.admin.appearance() }),
  /** Årshjul (D168): a refusal is the page's own state (the capability is missing), so it is not retried. */
  yearPlan: queryOptions({ queryKey: keys.admin.yearPlan, queryFn: () => api.admin.yearPlan(), retry: false }),
  yearPlanPreview: (input: YearPlanPreviewInput) =>
    queryOptions({
      queryKey: keys.admin.yearPlanPreview(input.today, input.unitId),
      queryFn: () => api.admin.yearPlanPreview(input),
      retry: false,
    }),
  /** Ingångar (D178): the entrances the person keeps, one draft, and what they may place in it. */
  entrances: queryOptions({ queryKey: keys.admin.entranceList, queryFn: () => api.admin.entrances() }),
  entrance: (slug: string) =>
    queryOptions({ queryKey: keys.admin.entrance(slug), queryFn: () => api.admin.entrance(slug) }),
  // Reach is counted for the saved audience. An older response belongs only to that entrance and audience.
  entranceOffers: (slug: string, saved: EntranceAdminView | undefined) =>
    queryOptions({
      queryKey: keys.admin.entranceOffers(slug, saved?.id, saved?.draft.audience),
      queryFn: () => api.admin.entranceOffers(slug),
      enabled: !!saved,
    }),
  connector: (id: string) =>
    queryOptions({ queryKey: keys.admin.connector(id), queryFn: () => api.admin.connector(id) }),
  preview: (id: string, role: Role) =>
    queryOptions({ queryKey: keys.admin.preview(id, role), queryFn: () => api.admin.preview(id, role) }),
  /** Modeller (D24): the list, one model, one provider. A 400 on a detail is "finns inte", as for a connector. */
  models: queryOptions({ queryKey: keys.admin.models, queryFn: () => api.admin.models() }),
  model: (id: string) => queryOptions({ queryKey: keys.admin.model(id), queryFn: () => api.admin.model(id) }),
  provider: (id: string) => queryOptions({ queryKey: keys.admin.provider(id), queryFn: () => api.admin.provider(id) }),
  /** What a provider's endpoint lists, for "Lägg till modell": the same check as "Testa", asked once a minute at most and never retried. */
  listed: (id: string) =>
    queryOptions({
      queryKey: keys.admin.listed(id),
      queryFn: () => api.admin.testProvider(id),
      staleTime: 60_000,
      retry: false,
    }),
};
/** The manifest reference (D60): one document, read once a visit. */
export const manifestReferenceQuery = queryOptions({
  queryKey: keys.manifestReference,
  queryFn: () => api.manifestReference(),
  staleTime: Infinity,
});
