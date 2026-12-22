import { cardDecisionVersion, ENTITY_ROWS_KEYS_MAX } from '@clew/contracts';
import type {
  CommitmentAddBody,
  DialogueActivityAddBody,
  DialogueActivityDoneBody,
  DialogueActivityEditBody,
  DialogueAssessBody,
  DialogueNoteAddBody,
  DialogueNoteEditBody,
  DialogueUnit,
  CommitmentsInput,
  CommitmentsResult,
  NewsResult,
  TalkBookingBody,
  TalkCalendarBody,
  TalkCalendarDecision,
  TalkHeldBody,
  TalksResult,
  GroupCapabilityInputType,
  GroupRelationInputType,
  GroupSearchResult,
  ProvisionerIssueInputType,
  ProvisionerKeyIssued,
  ProvisionerRotateInputType,
  UsersAdminOverview,
  UsersAdminPage,
  UsersAdminQueryType,
  StaffOverview,
  ManifestReference,
  DocumentRequest,
  ReviewEvidence,
  ReviewPreview,
  SiteHeaderView,
  AskValues,
  AskSearchOutput,
  EffectPreview,
  MeetingTimes,
  ConversationPage,
  WrittenTurn,
  ConversationMaterial,
  MaterialItem,
  MaterialOffer,
} from '@clew/contracts';
import type {
  AddModelInput,
  AddProviderInput,
  ModelDetail,
  ModelPatchInput,
  ModelSummary,
  ProviderDetail,
  ProviderPatchInput,
  ProviderSummary,
  ProviderTestReport,
} from '@clew/contracts';
import type {
  MenuEntry,
  SystemMark,
  ViewEntry,
  PanelViewSpec,
  SnoozeInput,
  SnoozePreset,
  AddConnectorInput,
  RefreshManifestInput,
  Area,
  AssistantActivityPage,
  AssistantMemoryInput,
  AssistantOwn,
  MandateGrant,
  MandateView,
  PersonalMandates,
  AssistantReach,
  AssistantReachInput,
  AssistantStatus,
  HandoverAssistant,
  Attention,
  AvailabilityInput,
  AvailabilityResult,
  CalendarEvent,
  CalendarMember,
  CalendarRoom,
  CancelEventInput,
  CreateEventInput,
  DayView,
  MoveProposalInput,
  RescheduleEventInput,
  CheckReport,
  ClewObject,
  ConnectorDetail,
  ConnectorHealth,
  ConnectorSettingsOutcome,
  SaveConnectorSettingsInput,
  ConnectorPatchInput,
  ConnectorPreview,
  ConnectorSummary,
  ConversationEvent,
  ConversationInput,
  RefreshAnswerInput,
  ConversationResponse,
  ExecutionSummary,
  ItemEvents,
  InviteePhoto,
  TurnEvent,
  ManifestDiff,
  Proposal,
  Role,
  Thread,
  TodayView,
  Verb,
} from '@clew/contracts';
import { sessionFetch } from '@clew/ui';
import type {
  AppearanceAdminView,
  YearPlanAdminView,
  YearPlanEntryInput,
  YearPlanNow,
  YearPlanPreviewInput,
  YearPlanYear,
  AppearanceLogoInputType,
  OrganisationOverview,
  OrganisationDirectoryUnit,
  OrganisationUnitSummary,
  OrganisationReporting,
  OrganisationUnitPeople,
} from '@clew/contracts';
import type {
  CompetenceHoldingBody,
  CompetenceImportBody,
  CompetenceImportOutcome,
  CompetenceMappingBody,
  CompetenceMergePreview,
  CompetenceMatrixInput,
  CompetenceMatrixOutput,
  CompetenceRequirementBody,
  CompetenceRequirementsOutput,
  CompetenceSearchBody,
  CompetenceSearchFileBody,
  CompetenceSearchOptions,
  CompetenceSearchPage,
  CompetenceTypeSearchBody,
  CompetenceTypeSearchOutput,
  CompetenceShareTargetBody,
  CompetenceShareTargetsOutput,
  CompetenceSourcesOutput,
  CompetenceTypeBody,
  CompetenceTypePatch,
  CompetenceTypesOutput,
  CompetenceValidityImpact,
  CompetenceApproval,
  CompetenceDecision,
  CompetenceOwnOutput,
  CompetenceSkillBody,
  CompetenceSkillChangeBody,
  CompetenceSkillRatingBody,
  CompetenceSkillValidation,
  CompetenceValidationBody,
  EntityActionStarted,
  EntityDetail,
  EntityKind,
  EntityList,
  EntityMatch,
  EntityNames,
  EntityRows,
  EntitySection,
  EntitySelect,
  EntitySummary,
  RecordActions,
  RecordDraftRef,
  StandaloneActionInput,
  StandaloneActions,
  Subject,
} from '@clew/contracts';
import type {
  BoardingImportBody,
  BoardingImportOutcome,
  BoardingItemAddBody,
  BoardingLayersOutput,
  BoardingPersonOutput,
  BoardingPlanOutput,
  BoardingPlansOutput,
  BoardingPreview,
  BoardingStartBody,
  BoardingSuggestionsOutput,
} from '@clew/contracts';

import type {
  EntranceAssistants,
  EntranceFigureValue,
  EntranceListing,
  EntranceOverview,
  EntrancePageReading,
  EntranceReading,
  EntranceTools,
  FavouriteInputType,
  FavouritesAnswer,
  FavouriteSourcesAnswer,
  FavouriteStarred,
} from '@clew/contracts/entrances';
import type {
  ToolPage,
  ToolRunChanged,
  ToolRunInput,
  ToolRunRefused,
  ToolRunResult,
  ToolRunStarted,
  ToolRunStateAnswer,
} from '@clew/contracts/tools-api';

import type {
  EntranceAdminList,
  EntranceAdminView,
  EntranceChangeInputType,
  EntranceCreateInputType,
  EntranceEditorsInputType,
  EntranceOffers,
  EntrancePublishInputType,
} from '@clew/contracts/entrances';

import { ApiError } from './api-error';
import { matrixQuery } from './competence-address';
export { ApiError };
export interface CorrectionExecution {
  id: string;
  state: ExecutionSummary['state'];
  result: { headline: string; rows: Array<{ ref: string; outcome: string; detail: string }> } | null;
}

/** Every call goes through the same-origin proxy with the session CSRF token. Errors carry the server's Swedish message. */
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await sessionFetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(response.status, 'Tjänsten svarade oväntat.');
  }
  if (!response.ok) {
    const failure = data as { error?: string; code?: string } | null;
    throw new ApiError(response.status, failure?.error ?? 'Något gick fel.', failure?.code);
  }
  return data as T;
}
/**
 * A conversation turn as it runs (D36): `POST /api/conversation/stream` answers with server-sent events, read here from
 * the response body. Each step and text delta goes to `onEvent`; the finished turn resolves, the server's Swedish error
 * rejects as an ApiError, and `signal` is Stoppa (the fetch aborts, the server stops the turn and writes nothing).
 */
const converseStream = (input: ConversationInput, onEvent: (event: TurnEvent) => void, signal?: AbortSignal) =>
  turnStream('/api/conversation/stream', input, onEvent, signal);
/** "Uppdatera svaret" (D181), answered as a question's turn is, except that it never ends as an offer. */
async function refreshStream(
  input: RefreshAnswerInput,
  onEvent: (event: TurnEvent) => void,
  signal?: AbortSignal,
): Promise<ConversationResponse> {
  const response = await turnStream('/api/conversation/refresh', input, onEvent, signal);
  if ('offer' in response) throw new ApiError(502, 'Tjänsten svarade oväntat.');
  return response;
}
async function turnStream(
  path: string,
  input: ConversationInput | RefreshAnswerInput,
  onEvent: (event: TurnEvent) => void,
  signal?: AbortSignal,
): Promise<ConversationResponse | { offer: HandoverAssistant; held?: 'person' | 'card' }> {
  const response = await sessionFetch(path, {
    method: 'POST',
    body: JSON.stringify(input),
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok || !response.body) {
    let message = 'Något gick fel.';
    try {
      message = ((await response.json()) as { error?: string }).error ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(response.status, message);
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value.replace(/\r\n/g, '\n');
    for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
      const data = buffer
        .slice(0, end)
        .split('\n')
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).replace(/^ /, ''))
        .join('\n');
      buffer = buffer.slice(end + 2);
      if (!data) continue;
      let event: ConversationEvent;
      try {
        event = JSON.parse(data) as ConversationEvent;
      } catch {
        throw new ApiError(502, 'Tjänsten svarade oväntat.');
      }
      if (event.type === 'done') {
        void reader.cancel();
        return event.response;
      }
      // Clew's assistant suggests another system's assistant: nothing was sent or saved, and the person is asked.
      if (event.type === 'offer') {
        void reader.cancel();
        return { offer: event.assistant };
      }
      // Clew held a question on its way to another system's assistant: it names the person's staff or one of their cards.
      if (event.type === 'hold') {
        void reader.cancel();
        return { offer: event.assistant, held: event.about };
      }
      if (event.type === 'error') {
        void reader.cancel();
        throw new ApiError(400, event.message);
      }
      onEvent(event);
    }
  }
  throw new ApiError(502, 'Svaret bröts innan det var klart. Försök igen.');
}
const post = <T>(path: string, body?: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
/** A tool's own address under `/api/tools` (D179): the connector that has it and the source's key for it. */
const toolPath = (connector: string, tool: string) =>
  `/api/tools/${encodeURIComponent(connector)}/${encodeURIComponent(tool)}`;
/** What a press of a tool's button answers that the page draws: the run, a refusal of the values, or a changed tool. */
export type ToolStartAnswer =
  | { kind: 'started'; started: ToolRunStarted }
  | { kind: 'refused'; refused: ToolRunRefused }
  | { kind: 'changed'; changed: ToolRunChanged };
/** What a read of a run's result answers that the page draws: the result, or the tool published again since the run. */
export type ToolResultAnswer = { kind: 'result'; result: ToolRunResult } | { kind: 'changed'; changed: ToolRunChanged };
/** One document of a run's result, by the revisions its DocumentBundle named (`ToolDocumentQuery`). */
export interface ToolDocumentRequest {
  connector: string;
  tool: string;
  run: string;
  document: string;
  revision: string;
  documentRevision: string;
}
/**
 * A file the server makes from what a body asks (a search's result, D121): its bytes and the name the server gave it.
 * Errors carry the server's Swedish message, as `call`'s do.
 */
async function file(path: string, body: unknown): Promise<{ blob: Blob; filename: string }> {
  const response = await sessionFetch(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    let message = 'Något gick fel.';
    try {
      message = ((await response.json()) as { error?: string }).error ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(response.status, message);
  }
  const named = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
  return { blob: await response.blob(), filename: named ?? 'fil.csv' };
}
const patch = <T>(path: string, body: unknown) => call<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => call<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const del = <T>(path: string) => call<T>(path, { method: 'DELETE' });
/**
 * A read capability as a view reads it (`POST /api/cap/<name>`): its output, its source and its declared view. The input
 * is the body, never the address: it can name a person or hold what was searched for, and an address lands in every
 * access log on the way (the web review of 2026-11-23, M4). A read all the same: it writes nothing.
 */
const readCapability = (name: string, input?: unknown) =>
  post<{ output: unknown; source?: string; view?: PanelViewSpec }>(`/api/cap/${encodeURIComponent(name)}`, input ?? {});
/** A read capability's output alone, through the same route the views use. */
const read = <T>(name: string, input: unknown) => readCapability(name, input).then(r => r.output as T);
const talkPath = (personId: string) => `/api/talks/${encodeURIComponent(personId)}`;
const commitmentPath = (id: string) => `/api/talks/commitments/${encodeURIComponent(id)}`;
const dialogueUnitPath = (unitId: string) => `/api/dialogue/units/${encodeURIComponent(unitId)}`;
const dialogueActivityPath = (id: string) => `/api/dialogue/activities/${encodeURIComponent(id)}`;
const dialogueNotePath = (id: string) => `/api/dialogue/notes/${encodeURIComponent(id)}`;
export const api = {
  organisation: {
    overview: () => call<{ units: OrganisationUnitSummary[] }>('/api/organisation'),
    unit: (id: string) => call<OrganisationDirectoryUnit>(`/api/organisation/units/${encodeURIComponent(id)}`),
    /** Which units report into which (D158): for every reader, the units the directory pushed. */
    reporting: () => call<OrganisationReporting>('/api/organisation/reporting'),
  },
  /** Personal (D94): the people on the units the signed-in manager manages; 403 for anyone else. */
  staff: () => call<StaffOverview>('/api/staff'),
  /**
   * Entities (D97): what sources say about a person or a unit, placed by Clew. `list` is a page of the reader's people
   * or units with the administrator's columns, lenses and the actions; `rows` is one source about the entities a page
   * draws (a column, the marks); `summary` is a lens over everybody as numbers and `match` the entity a lens's row is
   * about (D161); `detail` is one opened entity; `section` is one source's answer for it. A key the reader may not ask
   * about answers 404.
   */
  entities: {
    /**
     * The list, a page of each group (D161). Without a selection, or with one that narrows nothing, the first page of
     * every group, by address; with one that narrows, posted, so the words of a search stand in no address.
     */
    list: (kind: EntityKind, select?: EntitySelect) =>
      select && Object.keys(select).length
        ? post<EntityList>(`/api/entities/${kind}/list`, select)
        : call<EntityList>(`/api/entities/${kind}`),
    /**
     * One source about the entities a page draws, by Clew's key, posted so no key stands in an address. More keys than
     * one request takes are asked in several, and a source that did not answer one of them did not answer.
     */
    rows: async (kind: EntityKind, capability: string, entityKeys: readonly string[]): Promise<EntityRows> => {
      if (!entityKeys.length) return { capability, status: 'ok', rows: [] };
      const asked: Promise<EntityRows>[] = [];
      for (let i = 0; i < entityKeys.length; i += ENTITY_ROWS_KEYS_MAX)
        asked.push(
          post<EntityRows>(`/api/entities/${kind}/rows`, {
            capability,
            keys: entityKeys.slice(i, i + ENTITY_ROWS_KEYS_MAX),
          }),
        );
      const answers = await Promise.all(asked);
      const silent = answers.find(a => a.status !== 'ok');
      return silent ?? { ...answers[0]!, rows: answers.flatMap(a => a.rows) };
    },
    /** A lens over everybody of the list, or of one group of it, as numbers (D161). */
    summary: (kind: EntityKind, capability: string, group?: string) =>
      post<EntitySummary>(`/api/entities/${kind}/summary`, { capability, ...(group ? { group } : {}) }),
    /** The entity of the reader's list whose row in a lens holds these values (D161); no key when none does. */
    match: (kind: EntityKind, capability: string, fields: Record<string, string>) =>
      post<EntityMatch>(`/api/entities/${kind}/match`, { capability, fields }),
    detail: (kind: EntityKind, key: string) => call<EntityDetail>(`/api/entities/${kind}/${encodeURIComponent(key)}`),
    section: (kind: EntityKind, key: string, capability: string) =>
      call<EntitySection>(
        `/api/entities/${kind}/${encodeURIComponent(key)}/section?capability=${encodeURIComponent(capability)}`,
      ),
    /**
     * The names of the people and units a list is about, at most `ENTITY_NAMES_MAX` a request: a read, posted so the keys
     * stay out of the address. One the reader may not open is absent from the answer.
     */
    names: (subjects: readonly Subject[]) => post<EntityNames>('/api/entities/names', { subjects }),
    /**
     * Start one of the entity's actions from its menu, without the model (D97, D8): the answer is the card the person
     * decides on. A refusal is the source's Swedish sentence (400); an action the entity does not offer is a 404.
     */
    start: (kind: EntityKind, key: string, capability: string, values?: AskValues) =>
      post<EntityActionStarted>(`/api/entities/${kind}/${encodeURIComponent(key)}/actions`, {
        capability,
        ...(values ? { values } : {}),
      }),
  },
  /**
   * Actions about a record (D137): the record is its read and the input its page made it with, as the page's address
   * holds it. `actions` lists those the reader may take; `start` makes a propose's card with its answers (an execute's
   * card waits for the decision); `decide` makes an execute's card with the human decision in it, from the action
   * dialog's last button; `effect` reads "Det här händer" before anything exists. A read the reader may not call, a
   * record they cannot read and an action it does not offer them all answer 404, as an unknown address. `draft` on a
   * start or a decision names the assistant's draft it was sent from, which the server then marks as sent.
   */
  records: {
    actions: (read: string, input: Record<string, unknown>) =>
      call<RecordActions>(
        `/api/records/${encodeURIComponent(read)}/actions?input=${encodeURIComponent(JSON.stringify(input))}`,
      ),
    start: (
      read: string,
      input: Record<string, unknown>,
      capability: string,
      values?: AskValues,
      draft?: RecordDraftRef,
    ) =>
      post<EntityActionStarted>(`/api/records/${encodeURIComponent(read)}/actions`, {
        input,
        capability,
        ...(values ? { values } : {}),
        ...(draft ? { draft } : {}),
      }),
    decide: (
      read: string,
      input: Record<string, unknown>,
      capability: string,
      values: AskValues,
      draft?: RecordDraftRef,
    ) =>
      post<EntityActionStarted>(`/api/records/${encodeURIComponent(read)}/decide`, {
        input,
        capability,
        values,
        ...(draft ? { draft } : {}),
      }),
    effect: (read: string, input: Record<string, unknown>, capability: string, values: AskValues) =>
      post<EffectPreview>(`/api/records/${encodeURIComponent(read)}/effect`, { input, capability, values }),
  },
  /**
   * Actions that stand by themselves, about nobody (the system design for entrances, section 3): `list` the ones the
   * reader may start, each with what it asks; `start` makes a propose's card with its answers (an execute's card waits
   * for the decision); `decide` makes an execute's card with the human decision in it, from the action dialog's last
   * button; `effect` reads "Det här händer" before anything exists. One the reader may not start answers 404, as an
   * unknown address.
   */
  actions: {
    list: () => call<StandaloneActions>('/api/actions'),
    start: (capability: string, values?: AskValues) =>
      post<EntityActionStarted>('/api/actions', {
        capability,
        ...(values ? { values } : {}),
      } satisfies StandaloneActionInput),
    decide: (capability: string, values: AskValues) =>
      post<EntityActionStarted>('/api/actions/decide', { capability, values } satisfies StandaloneActionInput),
    effect: (capability: string, values: AskValues) =>
      post<EffectPreview>('/api/actions/effect', { capability, values } satisfies StandaloneActionInput),
  },
  /**
   * Audience entrances as a reader has them (D178): the published ones the reader may read, one resolved for them (an
   * entrance outside their audience, unpublished or unknown is the same 404), and what is read after its first answer,
   * one figure's value at a time and the assistants the reader may ask.
   */
  entrances: {
    list: () => call<EntranceListing>('/api/entrances'),
    /** Every published entrance, for everyone signed in: what the person has of each, and whether they make new ones. */
    overview: () => call<EntranceOverview>('/api/entrances/overview'),
    read: (slug: string) => call<EntranceReading>(`/api/entrances/${encodeURIComponent(slug)}`),
    figure: (slug: string, key: string, signal?: AbortSignal) =>
      call<EntranceFigureValue>(
        `/api/entrances/${encodeURIComponent(slug)}/figures/${encodeURIComponent(key)}`,
        signal ? { signal } : undefined,
      ),
    assistants: (slug: string, signal?: AbortSignal) =>
      call<EntranceAssistants>(
        `/api/entrances/${encodeURIComponent(slug)}/assistants`,
        signal ? { signal } : undefined,
      ),
    /** The entrance's tools the reader may run, each where it is drawn (D179 item 2), read after the first answer. */
    tools: (slug: string, signal?: AbortSignal) =>
      call<EntranceTools>(`/api/entrances/${encodeURIComponent(slug)}/tools`, signal ? { signal } : undefined),
    /** One guidance page of the entrance, resolved for the reader (D178 item 8). */
    page: (slug: string, page: string) =>
      call<EntrancePageReading>(`/api/entrances/${encodeURIComponent(slug)}/pages/${encodeURIComponent(page)}`),
  },
  /**
   * The person's stars ("Mina verktyg"): the starred things resolved for them now, in the order starred, and one star
   * added or taken away, answered with their stars in that entrance after the change.
   */
  favourites: {
    list: () => call<FavouritesAnswer>('/api/favourites'),
    /** The starred assistants and tools resolved by asking their sources: what the first answer left pending. */
    sources: () => call<FavouriteSourcesAnswer>('/api/favourites/sources'),
    star: (input: FavouriteInputType) => put<FavouriteStarred>('/api/favourites', input),
  },
  /**
   * Tools of connected systems (D179), as the person: the declaration a tool's page is drawn from, a run started by a
   * press and asked about until it ends, its result, a document's bytes and the release that lets the source erase it.
   * Nothing of a run is kept in the browser beyond the page (`queries.ts`).
   */
  tools: {
    page: (connector: string, tool: string) => call<ToolPage>(toolPath(connector, tool)),
    /**
     * A press of the tool's button: 200 with the run, 400 a refusal of the values (with the fields it is about, when it
     * names any), 409 a tool published again since the form was drawn (with its new declaration). Every other answer
     * throws, as `call` does; a 400 and a 409 are answers the page draws.
     */
    start: async (connector: string, tool: string, input: ToolRunInput): Promise<ToolStartAnswer> => {
      const response = await sessionFetch(`${toolPath(connector, tool)}/runs`, {
        method: 'POST',
        body: JSON.stringify(input),
        headers: { 'Content-Type': 'application/json' },
      });
      let data: unknown;
      try {
        const text = await response.text();
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new ApiError(response.status, 'Tjänsten svarade oväntat.');
      }
      if (response.ok) return { kind: 'started', started: data as ToolRunStarted };
      if (response.status === 409 && (data as ToolRunChanged | null)?.changed === true)
        return { kind: 'changed', changed: data as ToolRunChanged };
      if (response.status === 400) {
        const refused = data as Partial<ToolRunRefused> | null;
        return {
          kind: 'refused',
          refused: {
            error: refused?.error ?? 'Uppgifterna togs inte emot.',
            ...(refused?.fields ? { fields: refused.fields } : {}),
          },
        };
      }
      const failure = data as { error?: string; code?: string } | null;
      throw new ApiError(response.status, failure?.error ?? 'Något gick fel.', failure?.code);
    },
    state: (connector: string, run: string, signal?: AbortSignal) =>
      call<ToolRunStateAnswer>(
        `/api/tools/${encodeURIComponent(connector)}/runs/${encodeURIComponent(run)}`,
        signal ? { signal } : undefined,
      ),
    /**
     * A run's result, with the version of the form it was started from (`ToolResultQuery`): a 409 says that the tool
     * was published again since and its result no longer fits, with the new declaration, as a start's does.
     */
    result: async (connector: string, tool: string, run: string, version?: string): Promise<ToolResultAnswer> => {
      const query = version ? `?${new URLSearchParams({ version })}` : '';
      const response = await sessionFetch(
        `${toolPath(connector, tool)}/runs/${encodeURIComponent(run)}/result${query}`,
      );
      let data: unknown;
      try {
        const text = await response.text();
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new ApiError(response.status, 'Tjänsten svarade oväntat.');
      }
      if (response.ok) return { kind: 'result', result: data as ToolRunResult };
      if (response.status === 409 && (data as ToolRunChanged | null)?.changed === true)
        return { kind: 'changed', changed: data as ToolRunChanged };
      const failure = data as { error?: string; code?: string } | null;
      throw new ApiError(response.status, failure?.error ?? 'Något gick fel.', failure?.code);
    },
    /** A document of a run's result, its bytes (D179 item 10): 404 once the run is erased. */
    document: async (request: ToolDocumentRequest, signal: AbortSignal): Promise<ArrayBuffer> => {
      const q = new URLSearchParams({ revision: request.revision, documentRevision: request.documentRevision });
      const response = await sessionFetch(
        `${toolPath(request.connector, request.tool)}/runs/${encodeURIComponent(request.run)}/documents/${encodeURIComponent(request.document)}?${q}`,
        { signal },
      );
      if (!response.ok) {
        let message = 'Dokumentet kunde inte hämtas.';
        try {
          message = ((await response.json()) as { error?: string }).error ?? message;
        } catch {
          /* no JSON */
        }
        throw new ApiError(response.status, message);
      }
      return response.arrayBuffer();
    },
    /**
     * Lets the source erase a run that is not kept (D179 item 9). Sent with `keepalive`, so it is still sent when the
     * page is left; nothing waits for it, and a failure is the source's 15 minutes' to catch.
     */
    release: (connector: string, run: string) => {
      void sessionFetch(`/api/tools/${encodeURIComponent(connector)}/runs/${encodeURIComponent(run)}/release`, {
        method: 'POST',
        keepalive: true,
      }).catch(() => undefined);
    },
  },
  /**
   * Utvecklingssamtal (D96 items 7 to 9): the two composites of Clew's core connector and the built-in module's writes.
   * A person without a talks system has the reads refused; `queries.ts` turns that refusal into `null`. The writes are
   * only offered when a read said `writable`.
   */
  talks: {
    /** `clew.talks`: the open round and one row per person on the reader's units. */
    round: () => read<TalksResult>('clew.talks', {}),
    /** `clew.commitments`: without `person` the reader's own and those about the reader; with it one employee's (their user name, else their id). */
    commitments: (person?: string) =>
      read<CommitmentsResult>('clew.commitments', (person ? { person } : {}) satisfies CommitmentsInput),
    /** Marks the person's talk held, today in Swedish time unless `heldOn` says another day. */
    markHeld: (personId: string, body: TalkHeldBody = {}) =>
      post<{ id: string; heldOn: string }>(`${talkPath(personId)}/held`, body),
    /** Undoes a held mark. */
    unmarkHeld: (personId: string) => del<void>(`${talkPath(personId)}/held`),
    /** Registers when the person's talk takes place: a time agreed on by hand, with no invitation sent (D132). */
    book: (personId: string, body: TalkBookingBody) =>
      put<{ id: string; start: string; end: string }>(`${talkPath(personId)}/booking`, body),
    /** Removes a time registered by hand. */
    unbook: (personId: string) => del<void>(`${talkPath(personId)}/booking`),
    /** Settles what the calendar holds against the reader's booking: take its time, or drop or keep a time whose meeting is gone (D133). */
    settleCalendar: (personId: string, decision: TalkCalendarDecision) =>
      post<void>(`${talkPath(personId)}/booking/calendar`, { decision } satisfies TalkCalendarBody),
    /** Adds an action point in the person's talk, for the employee or the manager. */
    addCommitment: (personId: string, body: CommitmentAddBody) =>
      post<{ id: string }>(`${talkPath(personId)}/commitments`, body),
    /** Marks an action point done (its owner only). */
    complete: (id: string) => post<void>(`${commitmentPath(id)}/done`),
    /** Opens a done action point again. */
    reopen: (id: string) => del<void>(`${commitmentPath(id)}/done`),
  },
  /**
   * The follow-up dialogue (D118): one unit's dialogue and its writes, Clew's own routes. Refused while the module is
   * switched off for the person, and for a unit they do not follow up.
   */
  dialogue: {
    unit: (unitId: string) => call<DialogueUnit>(dialogueUnitPath(unitId)),
    assess: (unitId: string, body: DialogueAssessBody) =>
      post<{ id: string }>(`${dialogueUnitPath(unitId)}/assessments`, body),
    addActivity: (unitId: string, body: DialogueActivityAddBody) =>
      post<{ id: string }>(`${dialogueUnitPath(unitId)}/activities`, body),
    editActivity: (id: string, body: DialogueActivityEditBody) => patch<void>(dialogueActivityPath(id), body),
    complete: (id: string, body: DialogueActivityDoneBody = {}) => post<void>(`${dialogueActivityPath(id)}/done`, body),
    reopen: (id: string) => del<void>(`${dialogueActivityPath(id)}/done`),
    remove: (id: string) => del<void>(dialogueActivityPath(id)),
    /** The reader's own notes on an area (D120): written, changed and removed by their author only. */
    addNote: (unitId: string, body: DialogueNoteAddBody) =>
      post<{ id: string }>(`${dialogueUnitPath(unitId)}/notes`, body),
    editNote: (id: string, body: DialogueNoteEditBody) => patch<void>(dialogueNotePath(id), body),
    removeNote: (id: string) => del<void>(dialogueNotePath(id)),
  },
  /**
   * Kompetens (D108): the built-in module's own routes. They are refused while the module is switched off for the
   * person, and the catalogue is refused to someone who neither manages anyone nor administers it (a person reads the
   * types of their own registration from `ownTypes`); `queries.ts` turns that refusal into `null`.
   */
  competence: {
    /** The competence types a certificate can be registered for. */
    types: () => call<CompetenceTypesOutput>('/api/competence/types'),
    /** An administrator of the catalogue adds a type. */
    addType: (body: CompetenceTypeBody) => post<{ id: string }>('/api/competence/types', body),
    /** Changes a type: what the body does not name is kept; `validityMonths: null` removes the employer's rule. */
    updateType: (id: string, body: CompetenceTypePatch) =>
      patch<void>(`/api/competence/types/${encodeURIComponent(id)}`, body),
    /** Archives a type: it takes no new holdings and keeps the ones it has. */
    archiveType: (id: string) => post<void>(`/api/competence/types/${encodeURIComponent(id)}/archive`),
    /** Brings an archived type back; a merged one is refused, since a merge is not undone. */
    restoreType: (id: string) => post<void>(`/api/competence/types/${encodeURIComponent(id)}/restore`),
    /** What merging the type into another would move, in counts; nothing is written. */
    mergePreview: (id: string, into: string) =>
      call<CompetenceMergePreview>(
        `/api/competence/types/${encodeURIComponent(id)}/merge?into=${encodeURIComponent(into)}`,
      ),
    /** Merges the type into another: its holdings, requirements and mappings move, and it is archived as merged. */
    mergeTypes: (id: string, into: string) =>
      post<CompetenceMergePreview>(`/api/competence/types/${encodeURIComponent(id)}/merge`, { into }),
    /** Imports chosen rows of a file (D120 item 7), a part at a time: what the catalogue holds already is skipped. */
    importTypes: (body: CompetenceImportBody) => post<CompetenceImportOutcome>('/api/competence/types/import', body),
    /** What a new validity would do to the holdings counted from the type's rule, before it is saved. */
    validityImpact: (id: string, months: number | null) =>
      call<CompetenceValidityImpact>(
        `/api/competence/types/${encodeURIComponent(id)}/validity?months=${months === null ? 'none' : months}`,
      ),
    /** A manager registers a certificate for a person who reports to them. */
    register: (personId: string, body: CompetenceHoldingBody) =>
      post<{ id: string }>(`/api/competence/people/${encodeURIComponent(personId)}/holdings`, body),
    /** The manager a person reports to takes back a holding registered in Clew; a copied one is refused. */
    revokeHolding: (id: string) => del<void>(`/api/competence/holdings/${encodeURIComponent(id)}`),
    /** The reader's own registration (D108 item 7): whether anyone would decide it, and the ones that wait. */
    own: () => call<CompetenceOwnOutput>('/api/competence/own'),
    /** The types a person may register one of their own for: the catalogue's, archived ones left out. */
    ownTypes: () => call<CompetenceTypesOutput>('/api/competence/own/types'),
    /** The reader registers a holding of their own, for the manager they report to to approve. */
    registerOwn: (body: CompetenceHoldingBody) => post<{ id: string }>('/api/competence/own/holdings', body),
    /** The reader takes back their own registration while it waits. */
    withdrawOwn: (id: string) => del<void>(`/api/competence/own/holdings/${encodeURIComponent(id)}`),
    /** The reader removes their own registration that their manager rejected. */
    removeRejected: (id: string) => del<void>(`/api/competence/own/rejected/${encodeURIComponent(id)}`),
    /** The reader adds a skill of their own (D120): stored at once as their own rating; one they hold is refused. */
    rateOwnSkill: (body: CompetenceSkillRatingBody) => post<{ id: string }>('/api/competence/own/skills', body),
    /** The reader changes a skill of their own: its level and the interest mark. */
    changeOwnSkill: (id: string, body: CompetenceSkillChangeBody) =>
      put<void>(`/api/competence/own/skills/${encodeURIComponent(id)}`, body),
    /** The reader removes a skill of their own. */
    removeOwnSkill: (id: string) => del<void>(`/api/competence/own/skills/${encodeURIComponent(id)}`),
    /** A manager registers a skill for a person who reports to them, confirmed at once. */
    registerSkill: (personId: string, body: CompetenceSkillBody) =>
      post<{ id: string }>(`/api/competence/people/${encodeURIComponent(personId)}/skills`, body),
    /** A report's skill as the manager confirms it. */
    skill: (id: string) => call<CompetenceSkillValidation>(`/api/competence/skills/${encodeURIComponent(id)}`),
    /** The manager confirms the skill's level, or sets another. */
    validateSkill: (id: string, body: CompetenceValidationBody) =>
      post<void>(`/api/competence/skills/${encodeURIComponent(id)}/validation`, body),
    /** A registration of a report's own that waits for the reader's decision. */
    approval: (id: string) => call<CompetenceApproval>(`/api/competence/approvals/${encodeURIComponent(id)}`),
    /** The reader approves or rejects it. */
    decide: (id: string, decision: CompetenceDecision) =>
      post<void>(`/api/competence/approvals/${encodeURIComponent(id)}`, { decision }),
    /** The manager's matrix (D108 item 11): their reports against what is required of them, the set of columns `by`. */
    matrix: (input: CompetenceMatrixInput) =>
      call<CompetenceMatrixOutput>(`/api/competence/matrix${matrixQuery(input)}`),
    /**
     * Kompetenssökning (D121): what the page narrows by, refused to anyone without the relation; the types whose name or
     * area holds the words typed; one page of the people who hold a type; and the whole result as a file. What is
     * searched for travels in the body, never in an address, and every read is logged on the server.
     */
    searchOptions: () => call<CompetenceSearchOptions>('/api/competence/search'),
    findTypes: (body: CompetenceTypeSearchBody) =>
      post<CompetenceTypeSearchOutput>('/api/competence/search/types', body),
    search: (body: CompetenceSearchBody) => post<CompetenceSearchPage>('/api/competence/search', body),
    searchFile: (body: CompetenceSearchFileBody) => file('/api/competence/search.csv', body),
    /** The systems whose holdings are copied in (D108 item 9): each one's last read and its types with their mappings. */
    sources: () => call<CompetenceSourcesOutput>('/api/competence/sources'),
    /** Maps a type of a source to a catalogue type, or removes the mapping with `typeId: null`. */
    mapSourceType: (connectorId: string, body: CompetenceMappingBody) =>
      put<{ holdings: number }>(`/api/competence/sources/${encodeURIComponent(connectorId)}/mapping`, body),
    /** "Läs in nu": a read of one source, started at once. */
    readSource: (connectorId: string) => post<void>(`/api/competence/sources/${encodeURIComponent(connectorId)}/read`),
    /** The requirements on positions and units (D108 item 6), and the positions and units they can be set on. */
    requirements: () => call<CompetenceRequirementsOutput>('/api/competence/requirements'),
    /** Adds a requirement on one position, one unit or, for a manager, one of their reports. */
    addRequirement: (body: CompetenceRequirementBody) => post<{ id: string }>('/api/competence/requirements', body),
    /** Removes a requirement. */
    removeRequirement: (id: string) => del<void>(`/api/competence/requirements/${encodeURIComponent(id)}`),
    /** The share targets: a least share of a position's holders, on a unit's branch or the whole organisation. */
    shareTargets: () => call<CompetenceShareTargetsOutput>('/api/competence/share-targets'),
    /** Adds a share target. */
    addShareTarget: (body: CompetenceShareTargetBody) => post<{ id: string }>('/api/competence/share-targets', body),
    /** Removes a share target. */
    removeShareTarget: (id: string) => del<void>(`/api/competence/share-targets/${encodeURIComponent(id)}`),
  },
  /** The year plan (D168): what is on today for the signed-in manager, and their next twelve months. */
  yearPlan: {
    now: () => call<YearPlanNow>('/api/year-plan/now'),
    year: () => call<YearPlanYear>('/api/year-plan'),
  },
  /**
   * Introduktion och avslut (D124): the built-in module's own routes. Every one is refused (403) while the module is
   * switched off for the person; a refusal of what is asked is a 400 with a Swedish sentence to show as it is. The use
   * cases decide who may do what: a manager starts, adds and closes; an item's owner or the manager ticks it.
   */
  boarding: {
    /**
     * The open plans of the reader's reports and those the reader holds for someone since deactivated, the reader's own
     * open plans apart from them, and whether the reader manages a unit (D124 item 12).
     */
    plans: () => call<BoardingPlansOutput>('/api/boarding/plans'),
    /** The reports whose employment starts soon with no introduction. */
    suggestions: () => call<BoardingSuggestionsOutput>('/api/boarding/suggestions'),
    /** One person's plans, whether the reader may start one, the buddies to choose from and a suggested first day. */
    person: (personId: string) => call<BoardingPersonOutput>(`/api/boarding/people/${encodeURIComponent(personId)}`),
    /** One plan with its items, by phase; an owner who is neither manager nor person is given their own items. */
    plan: (id: string) => call<BoardingPlanOutput>(`/api/boarding/plans/${encodeURIComponent(id)}`),
    /** What starting the plan would make; writes nothing. */
    preview: (body: BoardingStartBody) => post<BoardingPreview>('/api/boarding/preview', body),
    /** The manager starts the plan; its items become work items in their owners' Att göra. */
    start: (body: BoardingStartBody) => post<{ id: string }>('/api/boarding/plans', body),
    /** The manager adds an item to one plan. */
    addItem: (planId: string, body: BoardingItemAddBody) =>
      post<{ id: string }>(`/api/boarding/plans/${encodeURIComponent(planId)}/items`, body),
    /** The manager closes the plan: every open item's card closes with it. */
    close: (planId: string) => post<void>(`/api/boarding/plans/${encodeURIComponent(planId)}/close`),
    /** An item ticked off by its owner or the manager; its card closes. */
    done: (itemId: string) => post<void>(`/api/boarding/items/${encodeURIComponent(itemId)}/done`),
    /** An item opened again; its card opens again. */
    notDone: (itemId: string) => del<void>(`/api/boarding/items/${encodeURIComponent(itemId)}/done`),
    /** An administrator with `admin.boarding` reads the organisation's layers. */
    layers: () => call<BoardingLayersOutput>('/api/boarding/layers'),
    /** An administrator imports a whole file of layers, as the page read it. */
    importLayers: (body: BoardingImportBody) => post<BoardingImportOutcome>('/api/boarding/layers/import', body),
  },
  /** The manifest field by field (D60): a public document, read with the plain fetch since no session or token belongs on it. */
  manifestReference: async () => {
    const response = await fetch('/api/protocol/manifest-reference.json');
    if (!response.ok) throw new ApiError(response.status, 'The reference could not be read.');
    return response.json() as Promise<ManifestReference>;
  },
  threads: () =>
    call<{
      threads: Thread[];
      sources?: Array<{ connector: string; state: string; lastSuccess: string | null; error: string | null }>;
      deliveries?: Array<{ id: string; threadId: string; kind: 'automatic' | 'reminder' }>;
    }>('/api/threads'),
  /** Alla samtal (WD-L1): one page of the person's conversations, the latest activity first; `after` is the last page's `next`. */
  conversations: (after: string | null) =>
    call<ConversationPage>('/api/conversations' + (after ? '?after=' + encodeURIComponent(after) : '')),
  /** What a question sent with this turn key came to (WD-L3): read after a stop or a broken answer. */
  writtenTurn: (turn: string) => call<WrittenTurn>(`/api/conversation/turns/${encodeURIComponent(turn)}`),
  claimDelivery: (id: string) => post<{ claimed: boolean }>(`/api/deliveries/${encodeURIComponent(id)}/claim`, {}),
  ask: (question: string) => post<Thread>('/api/ask', { question }),
  reply: (id: string, body: string) => post<Thread>(`/api/threads/${id}/reply`, { body }),
  /** Send the chosen times, on the planning card's version as the person was shown it (AM-4). */
  confirm: (id: string, proposalIds: string[], version: string) =>
    post<Thread>(`/api/threads/${id}/confirm`, { proposalIds, version }),
  undo: (id: string) => post<Thread>(`/api/threads/${id}/undo`),
  replan: (id: string, week: string) => post<Thread>(`/api/threads/${id}/replan`, { week }),
  dismiss: (id: string) => post<Thread>(`/api/threads/${id}/dismiss`),
  thread: (id: string) => call<Thread>(`/api/threads/${id}`),
  inviteePhotos: (id: string) => call<InviteePhoto[]>(`/api/threads/${encodeURIComponent(id)}/invitee-photos`),
  /** A work item's Händelser (D112 item 4), from its audit rows. */
  itemEvents: (id: string) => call<ItemEvents>(`/api/threads/${id}/events`),
  converse: (input: ConversationInput) => post<ConversationResponse>('/api/conversation', input),
  converseStream,
  refreshStream,
  /**
   * The conversation's page shows a conversation asked beside a page (D141 rule 6): it is marked opened once, and from
   * then on it is among Ny fråga's latest. Answers the conversation as it stands; another person's is a 404.
   */
  conversationOpened: (id: string) => post<Thread>(`/api/conversations/${encodeURIComponent(id)}/opened`),
  /**
   * A conversation's working material (D176 item 5): what the person may hand the assistant (no `offer`, nothing), a
   * file's bytes as the body with its name in a header, what a space holds before a conversation knows it, what a
   * conversation's holds now with what it no longer has, and one item taken away. The space is a random key, never the
   * material; a refusal carries the server's Swedish sentence as any other call's.
   */
  material: {
    offer: () => call<{ offer?: MaterialOffer }>('/api/conversation/material/offer'),
    put: (file: File, space?: string) =>
      call<{ space: string; item: MaterialItem }>(
        '/api/conversation/material' + (space ? '?space=' + encodeURIComponent(space) : ''),
        {
          method: 'POST',
          body: file,
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
          },
        },
      ),
    space: (space: string) =>
      call<ConversationMaterial>('/api/conversation/material?space=' + encodeURIComponent(space)),
    ofConversation: (id: string) =>
      call<{ material?: ConversationMaterial }>(`/api/conversations/${encodeURIComponent(id)}/material`),
    remove: (space: string, item: string) =>
      call<unknown>(`/api/conversation/material?space=${encodeURIComponent(space)}&item=${encodeURIComponent(item)}`, {
        method: 'DELETE',
      }),
  },
  /** What `@` can point at: the words typed after it and the refs in view, in the body (what is typed is often a name). */
  objects: (q: string, near: string[] = []) => post<{ objects: ClewObject[] }>('/api/objects', { q, near }),
  verbs: (id: string) => call<{ verbs: Verb[] }>(`/api/threads/${id}/verbs`),
  reopen: (id: string) => post<Thread>(`/api/threads/${id}/reopen`),
  assistantStatus: () => call<AssistantStatus>('/api/assistant/status'),
  /** The assistants of other systems the person may hand a conversation to; empty when no source has any for them. */
  handoverAssistants: () => call<{ assistants: HandoverAssistant[] }>('/api/assistant/handover'),
  /** What the assistant may fill in for what stands open (D138 item 7); a read, posted for the record's input. */
  assistantReach: (input: AssistantReachInput) => post<AssistantReach>('/api/assistant/reach', input),
  /**
   * The assistant's own data in Clew, which is the person's (D176 items 8 and 9): their active reminders, standing tasks
   * and notes now and whether the assistant may keep new notes, one of them taken away by the person, the switch for new
   * notes, and what the assistant did for the person without their press, a page at a time (`after` is the page
   * before's `next`). A removal answers 204; one that is not there any more a 404 with the server's Swedish sentence.
   */
  assistantOwn: {
    mandates: () => call<PersonalMandates>('/api/assistant/mandates'),
    grant: (input: MandateGrant) => post<MandateView>('/api/assistant/mandates', input),
    revoke: (id: string) => del<unknown>('/api/assistant/mandates/' + encodeURIComponent(id)),
    read: () => call<AssistantOwn>('/api/assistant/own'),
    removeReminder: (id: string) => del<unknown>(`/api/assistant/reminders/${encodeURIComponent(id)}`),
    removeTask: (id: string) => del<unknown>(`/api/assistant/tasks/${encodeURIComponent(id)}`),
    removeNote: (id: string) => del<unknown>(`/api/assistant/notes/${encodeURIComponent(id)}`),
    memory: (input: AssistantMemoryInput) => put<AssistantMemoryInput>('/api/assistant/memory', input),
    activity: (after: string | null) =>
      call<AssistantActivityPage>('/api/assistant/activity' + (after ? '?after=' + encodeURIComponent(after) : '')),
  },
  /** The person's own model in the composer (D24); null goes back to the default. */
  chooseModel: (modelId: string | null) => patch<AssistantStatus>('/api/assistant/model', { modelId }),
  today: () => call<TodayView>('/api/today'),
  attention: () => call<Attention>('/api/attention'),
  areas: () => call<{ areas: Area[]; menu?: MenuEntry[]; systems?: SystemMark[]; views?: ViewEntry[] }>('/api/areas'),
  connectors: () => call<{ connectors: unknown[]; tools: string[] }>('/api/connectors'),
  /**
   * The human decision on a work item's action (D45/D47), with the person's answers to its asks (D112) in `values`. It is
   * on the item as the person was shown it: its content revision and timestamp go with it, and the server refuses an item changed since.
   */
  act: (
    thread: Pick<Thread, 'id' | 'updatedAt' | 'decisionRevision'>,
    actionId: string,
    refs?: string[],
    reviews?: ReviewEvidence[],
    values?: AskValues,
  ) =>
    post<{ kind: 'execute'; thread: Thread } | { kind: 'read' | 'propose'; output: unknown; view?: PanelViewSpec }>(
      `/api/threads/${thread.id}/act`,
      { actionId, version: cardDecisionVersion(thread), refs, reviews, ...(values ? { values } : {}) },
    ),
  /** "Det här händer" (D112): what the action would write with these rows and answers, from its effect read. Writes nothing. */
  effect: (id: string, actionId: string, refs?: string[], values?: AskValues) =>
    post<EffectPreview>(`/api/threads/${id}/effect`, { actionId, refs, ...(values ? { values } : {}) }),
  /**
   * Free times for an action's meeting ask (D112) from the person's own calendar, before `before` (a work item's
   * deadline), and the person's own `date` when the dialog draws a day. Empty slots and no day without a calendar.
   */
  meetingTimes: (capability: string, property: string, options: { date?: string; before?: string } = {}) =>
    call<MeetingTimes>(
      `/api/asks/times?${new URLSearchParams({
        capability,
        property,
        ...(options.date ? { date: options.date } : {}),
        ...(options.before ? { before: options.before } : {}),
      })}`,
    ),
  /** The answers the source knows for a text an action asks for (D163). */
  askSearch: (capability: string, property: string, query: string) =>
    post<AskSearchOutput>('/api/asks/search', { capability, property, query }),
  undoReceipt: (id: string) => post<Thread>(`/api/threads/${id}/undo-receipt`),
  retryRejected: (id: string) => post<Thread>(`/api/threads/${id}/retry`),
  /** One item's document for the review flow (D70). */
  preview: (id: string, ref: string) =>
    call<ReviewPreview>(`/api/threads/${id}/preview?ref=${encodeURIComponent(ref)}`),
  documentHref: (request: DocumentRequest) =>
    '/api/documents/content?request=' + encodeURIComponent(JSON.stringify(request)),
  document: async (request: DocumentRequest, signal: AbortSignal) => {
    const response = await sessionFetch(
      '/api/documents/content?request=' + encodeURIComponent(JSON.stringify(request)),
      { signal },
    );
    if (!response.ok) {
      let message = 'Dokumentet kunde inte hämtas.';
      try {
        message = (await response.json()).error ?? message;
      } catch {
        /* no JSON */
      }
      throw new ApiError(response.status, message);
    }
    return response.arrayBuffer();
  },
  checkExecution: (id: string) => post<Thread>(`/api/threads/${id}/execution/check`),
  /** The person lets go of a decision in doubt, having seen in the source that it did not go through (DE-M2). */
  releaseExecution: (id: string) => post<Thread>(`/api/threads/${id}/execution/release`),
  approveCorrection: (input: { decisionId: string; operation: string; payload: unknown }) =>
    post<CorrectionExecution>('/api/executions', input),
  correctionExecution: (id: string) => call<CorrectionExecution>(`/api/executions/${encodeURIComponent(id)}`),
  checkCorrection: (id: string) => post<CorrectionExecution>(`/api/executions/${encodeURIComponent(id)}/reconcile`),
  snooze: (id: string, input: SnoozeInput = {}) => post<Thread>(`/api/threads/${id}/snooze`, input),
  snoozePresets: () => call<{ presets: SnoozePreset[] }>('/api/snooze/presets'),
  /** The person says the next step is someone else's and taken (D139), and takes that back. */
  handOn: (id: string) => post<Thread>(`/api/threads/${id}/hand-on`),
  handBack: (id: string) => post<Thread>(`/api/threads/${id}/hand-back`),
  remindInvitees: (id: string) => post<Thread>(`/api/threads/${id}/remind-invitees`),
  remind: (id: string, seconds: number) =>
    post<{ id: string; fireAt: string; thread: Thread }>(`/api/threads/${id}/remind`, { seconds }),
  cancelReminder: (id: string, workflowId: string) => post<Thread>(`/api/threads/${id}/remind/cancel`, { workflowId }),
  capability: readCapability,
  runCapability: (name: string, input?: unknown) => post<{ output: unknown }>(`/api/cap/${name}`, input ?? {}),
  // Administration (D23). Every call is checked again on the server; no secret ever comes back.
  /** The shared header (D88): what the person's header connector lists for them, else Clew's default. */
  header: () => call<SiteHeaderView>('/api/header'),
  /**
   * `clew.news` (D112, amended 2026-11-11): the news from every source the person may read, newest first. Refused for a
   * person with no news source; `queries.ts` turns that refusal into `null`.
   */
  news: () => read<NewsResult>('clew.news', {}),
  admin: {
    connectors: () => call<{ connectors: ConnectorSummary[] }>('/api/admin/connectors'),
    units: () => call<{ units: Array<{ id: string; label: string }> }>('/api/admin/units'),
    groups: () => call<{ groups: Array<{ id: string; label: string }> }>('/api/admin/groups'),
    // Användare (D62, D85): the provisioned people and the group-capability rows.
    users: () => call<UsersAdminOverview>('/api/admin/users'),
    // One page of the people (D100). A read sent as a body, so a searched name is in no address.
    usersPage: (query: UsersAdminQueryType) => post<UsersAdminPage>('/api/admin/users/search', query),
    // The group picker searches every group of the organisation (D85), in a body as the people list asks; a search a
    // newer one replaced is stopped with `signal`.
    searchGroups: (text: string, signal?: AbortSignal) =>
      call<GroupSearchResult>('/api/admin/users/groups/search', {
        method: 'POST',
        body: JSON.stringify({ text }),
        ...(signal ? { signal } : {}),
      }),
    addGroupCapability: (input: GroupCapabilityInputType) =>
      post<UsersAdminOverview>('/api/admin/users/group-capabilities', input),
    removeGroupCapability: (input: GroupCapabilityInputType) =>
      post<UsersAdminOverview>('/api/admin/users/group-capabilities/remove', input),
    // D121: a group gives a relation to people by grant, mapped beside the capabilities.
    addGroupRelation: (input: GroupRelationInputType) =>
      post<UsersAdminOverview>('/api/admin/users/group-relations', input),
    removeGroupRelation: (input: GroupRelationInputType) =>
      post<UsersAdminOverview>('/api/admin/users/group-relations/remove', input),
    // The catalogues' keys (D107). The answer to issuing or rotating one carries the key, once.
    issueProvisioner: (input: ProvisionerIssueInputType) =>
      post<ProvisionerKeyIssued>('/api/admin/users/provisioners', input),
    rotateProvisioner: (id: string, input: ProvisionerRotateInputType) =>
      post<ProvisionerKeyIssued>(`/api/admin/users/provisioners/${encodeURIComponent(id)}/rotate`, input),
    revokeProvisioner: (id: string) =>
      post<UsersAdminOverview>(`/api/admin/users/provisioners/${encodeURIComponent(id)}/revoke`),
    // Organisation (D99): the organisation tree as the catalogue pushed it, and the people of one unit.
    organisation: () => call<OrganisationOverview>('/api/admin/organisation'),
    organisationReporting: () => call<OrganisationReporting>('/api/admin/organisation/reporting'),
    organisationUnit: (unitId: string) =>
      call<OrganisationUnitPeople>(`/api/admin/organisation/units/${encodeURIComponent(unitId)}`),
    // Utseende (D98): the installation's name, theme file and logo.
    appearance: () => call<AppearanceAdminView>('/api/admin/appearance'),
    setName: (name: string) =>
      call<AppearanceAdminView>('/api/admin/appearance/name', { method: 'PUT', body: JSON.stringify({ name }) }),
    clearName: () => del<AppearanceAdminView>('/api/admin/appearance/name'),
    setTheme: (file: unknown) =>
      call<AppearanceAdminView>('/api/admin/appearance/theme', { method: 'PUT', body: JSON.stringify({ file }) }),
    clearTheme: () => del<AppearanceAdminView>('/api/admin/appearance/theme'),
    setLogo: (input: AppearanceLogoInputType) =>
      call<AppearanceAdminView>('/api/admin/appearance/logo', { method: 'PUT', body: JSON.stringify(input) }),
    clearLogo: () => del<AppearanceAdminView>('/api/admin/appearance/logo'),
    // Årshjul (D168): the year plan's entries, behind `admin.yearplan`. Every change answers with the list.
    yearPlan: () => call<YearPlanAdminView>('/api/admin/year-plan'),
    yearPlanPreview: (input: YearPlanPreviewInput) =>
      post<YearPlanYear & { now: YearPlanNow }>('/api/admin/year-plan/preview', input),
    createYearPlanEntry: (entry: YearPlanEntryInput) => post<YearPlanAdminView>('/api/admin/year-plan', entry),
    changeYearPlanEntry: (id: string, revision: number, entry: YearPlanEntryInput) =>
      put<YearPlanAdminView>(`/api/admin/year-plan/${encodeURIComponent(id)}`, { revision, entry }),
    removeYearPlanEntry: (id: string, revision: number) =>
      del<YearPlanAdminView>(`/api/admin/year-plan/${encodeURIComponent(id)}?revision=${revision}`),
    // Ingångar (D178): the entrances the person keeps, one draft, what they may place, and its changes.
    entrances: () => call<EntranceAdminList>('/api/admin/entrances'),
    createEntrance: (input: EntranceCreateInputType) => post<EntranceAdminView>('/api/admin/entrances', input),
    entrance: (slug: string) => call<EntranceAdminView>(`/api/admin/entrances/${encodeURIComponent(slug)}`),
    entranceOffers: (slug: string) => call<EntranceOffers>(`/api/admin/entrances/${encodeURIComponent(slug)}/offers`),
    changeEntrance: (slug: string, input: EntranceChangeInputType) =>
      call<EntranceAdminView>(`/api/admin/entrances/${encodeURIComponent(slug)}/draft`, {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    publishEntrance: (slug: string, input: EntrancePublishInputType) =>
      post<EntranceAdminView>(`/api/admin/entrances/${encodeURIComponent(slug)}/publish`, input),
    entranceEditors: (slug: string, input: EntranceEditorsInputType) =>
      call<EntranceAdminView>(`/api/admin/entrances/${encodeURIComponent(slug)}/editors`, {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    removeEntrance: (slug: string, id: string) =>
      del<Record<string, never>>(`/api/admin/entrances/${encodeURIComponent(slug)}?id=${encodeURIComponent(id)}`),
    connector: (id: string) => call<ConnectorDetail>(`/api/admin/connectors/${id}`),
    add: (input: AddConnectorInput) =>
      post<{ connector: ConnectorDetail; report: CheckReport }>('/api/admin/connectors', input),
    update: (id: string, input: ConnectorPatchInput) => patch<ConnectorDetail>(`/api/admin/connectors/${id}`, input),
    remove: (id: string) => del<{ closedCards: number }>(`/api/admin/connectors/${id}`),
    rotateSecret: (id: string, secret: string) =>
      post<ConnectorDetail>(`/api/admin/connectors/${id}/secret`, { secret }),
    /** The values for the settings the connector declares (D167); a secret goes in and never comes out. */
    saveSettings: (id: string, input: SaveConnectorSettingsInput) =>
      call<{ connector: ConnectorDetail; outcome: ConnectorSettingsOutcome }>(`/api/admin/connectors/${id}/settings`, {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    test: (id: string) =>
      post<CheckReport & { health: ConnectorHealth; offered: boolean }>(`/api/admin/connectors/${id}/test`),
    /** `offered` names the offer reviewed, when applying it (D144). */
    refresh: (id: string, input: RefreshManifestInput) =>
      post<{ diff: ManifestDiff; connector: ConnectorDetail }>(`/api/admin/connectors/${id}/refresh`, input),
    preview: (id: string, role: Role, unitId?: string) =>
      call<ConnectorPreview>(
        `/api/admin/connectors/${id}/preview?role=${role}` + (unitId ? `&unitId=${encodeURIComponent(unitId)}` : ''),
      ),
    // Modeller (D24): providers and the models under them. A key goes in, never comes out.
    models: () => call<{ providers: ProviderSummary[]; models: ModelSummary[] }>('/api/admin/models'),
    model: (id: string) => call<ModelDetail>(`/api/admin/models/${id}`),
    addModel: (input: AddModelInput) =>
      post<{ model: ModelDetail; report: ProviderTestReport }>('/api/admin/models', input),
    updateModel: (id: string, input: ModelPatchInput) => patch<ModelDetail>(`/api/admin/models/${id}`, input),
    removeModel: (id: string) => del<{ removed: true }>(`/api/admin/models/${id}`),
    testModel: (id: string) => post<ProviderTestReport>(`/api/admin/models/${id}/test`),
    provider: (id: string) => call<ProviderDetail>(`/api/admin/providers/${id}`),
    addProvider: (input: AddProviderInput) =>
      post<{ provider: ProviderDetail; report: ProviderTestReport }>('/api/admin/providers', input),
    updateProvider: (id: string, input: ProviderPatchInput) =>
      patch<ProviderDetail>(`/api/admin/providers/${id}`, input),
    removeProvider: (id: string) => del<{ removed: true }>(`/api/admin/providers/${id}`),
    /** `baseUrl` is the address the page showed: the server refuses the key when the provider has moved host since. */
    providerKey: (id: string, apiKey: string, baseUrl: string) =>
      post<ProviderDetail>(`/api/admin/providers/${id}/key`, { apiKey, baseUrl }),
    testProvider: (id: string) => post<ProviderTestReport>(`/api/admin/providers/${id}/test`),
  },
  calendar: (from?: string) =>
    call<{ from: string; events: CalendarEvent[]; proposals: Proposal[] }>(
      '/api/calendar' + (from ? `?from=${from}` : ''),
    ),
  // A person's own bookings and proposal moves (D28). The day view is a read capability, so the side panel reaches it the same way as any view.
  calendarDay: (date: string) => read<DayView>('calendar.day', { date }),
  members: () => call<{ members: CalendarMember[] }>('/api/calendar/members'),
  rooms: () => call<{ rooms: CalendarRoom[] }>('/api/calendar/rooms'),
  availability: (input: AvailabilityInput) => post<AvailabilityResult>('/api/calendar/availability', input),
  createEvent: (input: CreateEventInput) => post<Thread>('/api/calendar/events', input),
  rescheduleEvent: (input: RescheduleEventInput) => post<Thread>('/api/calendar/events/reschedule', input),
  cancelEvent: (input: CancelEventInput) => post<Thread>('/api/calendar/events/cancel', input),
  moveProposal: (threadId: string, proposalId: string, input: MoveProposalInput) =>
    post<Thread>(`/api/threads/${threadId}/proposals/${proposalId}/move`, input),
};
