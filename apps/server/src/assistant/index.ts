import type {
  AskedBeside,
  AskValues,
  AssistantAct,
  AssistantReach,
  AssistantReachInput,
  AuthenticatedContext,
  CalendarEvent,
  Chip,
  ClewAction,
  Handover,
  HandoverAssistant,
  ConversationInput,
  ConversationResponse,
  MessageMeta,
  ModelCall,
  ModelRef,
  OpenThing,
  Prepared,
  SearchResult,
  SourceCitation,
  StandaloneAction,
  Thread,
  ToolStart,
  TurnEvent,
  TurnStep,
  Verb,
  View,
  ViewRef,
  WrittenTurn,
} from '@clew/contracts';
import { Value } from 'typebox/value';
import {
  ABOUT_SUBJECTS_MAX,
  ACTS_MAX,
  ASK_QUERY_MAX,
  AskSearchOutputSchema,
  CONSULTS_MAX,
  withHandover,
  matchesWrittenTurn,
  OPEN_THING_INPUT_MAX,
  PROTOCOL_PERSON_RELATIONS,
  turnPageHash,
  turnRequestKey,
  UNIT_RELATIONS,
  viewRows,
  type AboutSubject,
} from '@clew/contracts';
import { namedSubjects } from '../threads/domain';
import type { ThreadTx } from '../threads/model';
import { citationsOf, parseAnswer, visibleSoFar } from './answer';
import {
  audiencedActorOf,
  answersOf,
  CLEW_SOURCE,
  modelReading,
  readsSummary,
  SEARCH_CONNECTOR,
} from '@clew/connectors';
import { dayLabel, displayDate, timeLabel, weekNumber } from '@clew/calendar/dates';
import { InputError } from '../context';
import { cardRows, namedItems, type CardRows } from './card';
import { resolveChips, type ResolvedChips, type ResolvedObject } from './chips';
import {
  openThingLines,
  PAGE_KINDS,
  serialiseContext,
  sourceLine,
  type OpenThingLine,
  type PageKind,
  type PageThing,
} from './context';
import { FIND_TOOL, findTool, FOUND_MAX, indexLines, planTools, toolSize, type CatalogueRead } from './catalogue';
import { ACTION_MISSING, ACTION_UNSTARTED, actionAsks, actionValues } from './actions';
import { routeFixed } from './fixed';
import {
  headingFollowUps,
  matchCapability,
  matchCards,
  matchPropose,
  nearest,
  searchAnswer,
  templatedAnswer,
  viewAnswer,
  viewInput,
} from './router';
import {
  FIXED_ANSWER,
  HISTORY_MESSAGE_MAX,
  modelAnswer,
  ModelUnavailable,
  systemPrompt,
  TOOL_STEPS,
  TURN_MS,
  type AfterRead,
  type ModelUsage,
  type ReadRecord,
  type ToolCallRecord,
} from './model';
import {
  DRAFT_TOOL,
  draftableActions,
  draftableRecordActions,
  draftTool,
  saidIn,
  standingDraft,
  type ActionDraft,
  type DraftableAction,
} from './drafts';
import { ownOverlaps, prepareCancelTool, prepareMoveTool, PREPARE_TOOLS, PREPARED_TITLES } from './prepared';
import { heardStart, PREPARE_TOOL, prepareTool } from './tools';
import { whyNotChangeable } from '../modules/calendar/domain';
import { listObjects } from './objects';
import { openedPath } from './opened';
import {
  namedWork,
  openPersonLine,
  PERSON_TOOL,
  peopleInTurn,
  peopleLines,
  personAnswer,
  personSubject,
  personTool,
  speaksOf,
  type ManagedPerson,
  type PeopleInTurn,
} from './people';
import { WireError, type AloneOutcome, type AssistantDeps, type ResolvedModel } from './ports';
import { openOwn, OWN_DATA_TOOLS, turnActs, whenWords, type OwnSession, type TurnActs } from './own';
import { draftSelection, parseVerb, verbsFor } from './verbs';
import { isStandingItem, sentAsRead, threadAccess } from '../threads/access';
import { HandoverHeld, HandoverOffered, TurnStopped } from './domain';
import { assistantLine, handoverPath, ROUTABLE_MAX } from './handover';
import { MATERIAL_STEPS, MATERIAL_TOOLS, MATERIAL_TURN_MS, openMaterial, type MaterialSession } from './material';
import {
  consultation,
  consultAudit,
  consultTool,
  CONSULT_MS,
  CONSULT_TOOL,
  modelTime,
  type Consult,
  type HeldFor,
} from './consult';
import { askTitle, clippedTitle, type TitleCall } from './title';

export { HandoverHeld, HandoverOffered, TurnStopped } from './domain';
export type { AssistantDeps, ModelResolver } from './ports';
export { verbsFor } from './verbs';

type Produced = {
  body: string;
  source: string;
  shape: ConversationResponse['shape'];
  assistant: ConversationResponse['assistant'];
  view?: ViewRef;
  /** Which rows of the view the card draws (`cardRows`). */
  viewRows?: CardRows;
  /** The work items among the rows the answer names (`namedItems`). */
  viewItems?: string[];
  draft?: NonNullable<ConversationResponse['draft']>;
  /** An action about the record that stood open, filled in by the model and not sent (D137 item 4). */
  recordDraft?: NonNullable<ConversationResponse['recordDraft']>;
  /** A decision of Clew's own the model filled in and nothing sent (`prepared.ts`): the last one the turn heard. */
  prepared?: Prepared;
  /**
   * A tool start the model prepared and nothing started (`tools.ts`, D176 item 3): the last one the turn heard, with the
   * values it filled in, kept with the answer (`MessageMeta.toolStart`) and nowhere else: the audit row names the tool
   * and how many fields, never a field or a value.
   */
  toolStart?: ToolStart;
  forslag?: { threadId: string };
  clewActions: ClewAction[];
  toolCalls?: ToolCallRecord[];
  followUps: string[];
  sources?: SourceCitation[];
  /** The administered model that wrote the answer (D24). */
  model?: ModelRef;
  /** Work items about a person the model looked up in the turn (D115), drawn with the answer. */
  cards?: string[];
  /** What the answer's text was written from besides its reads (`MessageMeta.basis`). */
  basis?: Basis;
  /**
   * Whom the earlier answers the model was handed were about (D150): an answer written from them is about the same
   * people, though this turn read about nobody and its words name nobody. `aboutMore` where one of them was about more
   * people than it held.
   */
  about?: AboutSubject[];
  aboutMore?: true;
  /** The view is a chart the model drew of the working material (D176 item 5), read again by its name. */
  chart?: true;
};
/** `MessageMeta.basis`: the work items whose text, and the connectors whose data, an answer was written from. */
type Basis = NonNullable<MessageMeta['basis']>;
const basisOf = (items: Iterable<string>, connectors: Iterable<string>, capabilities: Iterable<string> = []): Basis => {
  // Each value once, where it was named last: one pointed at again is among the newest, and the list keeps those.
  const list = (values: Iterable<string>) => [...new Set([...values].reverse())].reverse().slice(-100);
  const [i, c, r] = [list(items), list(connectors), list(capabilities)];
  return {
    ...(i.length ? { items: i } : {}),
    ...(c.length ? { connectors: c } : {}),
    ...(r.length ? { capabilities: r } : {}),
  };
};
/** The model path did not answer (D8): the router takes over and the reason is kept with the turn. */
type ModelUnavailableOutcome = { unavailable: string };
/** The model suggests an assistant of another system for the question (D125 item 11): which one. */
type HandedOutcome = { handTo: string };
const SEARCH_TOOL = SEARCH_CONNECTOR + '.search';
/** A question's turn key as the page makes it (`TurnKey`). */
const TURN_KEY = /^[A-Za-z0-9-]{8,64}$/;
/**
 * How long the page's read-back after Stoppa waits for a turn with its key still running in this process (WD-L3): long
 * enough for a stopped turn to write what it must (a propose's item as its answer), short enough that a turn that does
 * not end holds no request open.
 */
const TURN_WAIT_MS = 3000;
/** Waits until `run` has settled, `ms` at most; neither its answer nor its failure is the waiter's. */
async function settledWithin(run: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    run.then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>(resolve => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}
/**
 * A question sent under a key that is another question's: another person's, or this person's for another conversation,
 * other words or another assistant. It is refused before anything is asked, and the words do not say which, so nobody
 * learns that a key is held elsewhere.
 */
const KEY_REFUSED = 'Frågan kunde inte ställas. Skriv den igen.';
/** What a caller hears while a turn runs (D36): the capabilities it reads and the model's text so far; `signal` is the person pressing Stoppa. */
export interface TurnObserver {
  emit?: (event: TurnEvent) => void;
  signal?: AbortSignal;
  /**
   * The caller can ask the person whether a question should go to another system's assistant (D125 item 11): only
   * then is Clew's own model offered the choice, and a choice ends the turn as `HandoverOffered`, with no conversation
   * saved: its audit row (`conversation.offered`) says which model was sent what.
   */
  offers?: boolean;
}
/**
 * One read a turn made (D122 item 8): which capability, and how many rows it answered where it answers rows, or that it
 * failed (refused, as a read about someone the person may not ask about is, or not answered). Never what it answered: the
 * turn's audit row carries this list, and a row of content never enters it.
 */
type TurnRead = { capability: string; rows?: number; failed?: true };
/**
 * One turn's way out: its events, its stop signal, the capability runner that reports each read as a step, and the
 * reads it made, in order.
 */
interface Turn {
  emit: (event: TurnEvent) => void;
  signal: AbortSignal | undefined;
  /**
   * Run a capability for the turn; `model` names the model whose tool call it is, and a propose's audit row says so.
   * Every read of a turn, the router's as the model's, holds only what the assistant may have (`RunContext.forModel`):
   * what it answers is the model's now or later in the conversation.
   */
  run: <O = unknown>(name: string, input: unknown, by?: { model: string }) => Promise<O>;
  reads: TurnRead[];
  /**
   * Whom the turn was about (D150): every person and unit a read of the turn named that the asker may ask about, as
   * the registry resolved them, nested reads included, and the people the turn itself brought in (a name the question
   * wrote, a person the model looked up, the person whose page stood open). Kept with the answer the turn saves, which
   * is shown again only while the asker stands to each of them as they did.
   */
  about: AboutSubject[];
  /**
   * The work items and conversations whose title or text the turn was given (D150), as they were read for it: what the
   * person pointed at, a card the question named, the asker's work about the people it named or looked up. Whom they
   * are about is read from these, never from a later read of the same items, so the answer is about what was in hand.
   */
  items: Thread[];
  /**
   * The work items the turn was given the title, the state and the last day of and nothing more (D150): the asker's
   * work about the people it named or looked up, and the rows a read of their work answered. Whom such an item names
   * is kept; what was replied in it never reached the turn, and adds nobody.
   */
  titled: Thread[];
  /**
   * Whom the earlier answers the model was handed were about (D150), set when the history is heard: the turn's answer is
   * about them whatever the call came to, a work item it started before it failed or was stopped included.
   */
  heard?: { about: AboutSubject[]; more: boolean };
  /**
   * The work item a propose called in this turn became, and what the propose was given (`begin`); or the work item an
   * action that stands by itself became, which `clew.prepare` started, and the answers the model gave it (`startAction`).
   */
  started?: { threadId: string; capability: string; input: Record<string, unknown> };
  /**
   * Start an action that stands by itself for the person (D176 item 3): its work item, through the person's own start
   * (`AssistantDeps.actions`), with nothing sent; the answers the model gave stand in the item's draft, and under an
   * administrator's rule the server decides it (D176 item 8). Answers the model as a propose's start does.
   */
  startAction: (
    action: StandaloneAction,
    values: AskValues,
    by: { model: string },
    leftOut?: Array<{ fält: string; varför: string }>,
  ) => Promise<Record<string, unknown>>;
  /** The conversation before this turn, set when it is read: an earlier draft's values stand in a draft made now. */
  history?: Thread['messages'];
  /**
   * The model the turn called and what the call cost (D91), set when the call ends, whether it answered, failed or was
   * stopped: the turn's record says which model was sent what, also when the router answered or nothing was saved.
   */
  called?: { model: ModelRef; call: ModelCall };
  /**
   * The assistants of other systems the turn consulted (D177 item 9), in the order asked: each answer is kept with the
   * turn's answer and has its audit row, whatever answered the person's question after it.
   */
  consulted: Consult[];
  /** The model chose another system's assistant for a question D125 item 13 holds, and nothing left Clew: by kind. */
  assistantHeld?: HeldFor;
  /** The turn's next step id (`steg-<n>`): the reads and the consults of a turn are numbered in one sequence. */
  step: () => string;
  /**
   * The conversation's working material as the turn opened it (D176 item 5), on a turn Clew's own model answers with
   * tools for a person with a workbench: what the question brought, what the turn kept and did with it, for the
   * messages and the audit row whatever path answered.
   */
  material?: MaterialSession;
  /**
   * What the turn carried out alone (D176 item 8): reminders and notes it wrote or took away, and an action the server
   * decided under an administrator's rule. Kept on the answer (`MessageMeta.acts`); a turn that did any of it is
   * written whole, also when it was stopped or its model failed after, as one whose propose became a work item is.
   */
  acts: TurnActs;
  /** The assistant's own tools over the person's own data, opened for a turn the model answers with tools. */
  own?: OwnSession;
  /** The action the server carried out for the person under an administrator's rule, at most one a turn. */
  alone?: { thread: string; capability: string; state: Extract<AloneOutcome, { acted: true }>['state'] };
  /**
   * The conversation the turn is written in, set when it is read: `id` is its id, the new one's given once, and
   * `stored` stores a new one before a write that names it (`OwnBy.conversation`), so nothing names a conversation that
   * is not there. The turn's own write then completes it.
   */
  conversation?: { id: () => string; stored: () => Promise<string> };
  /**
   * The standing task this turn carries out (D176 item 9, `ConverseOptions.standing`), by its id: the turn reads and may
   * prepare, writes nothing in the person's own data and carries nothing out under an administrator's rule.
   */
  standing?: { task: string };
  /**
   * The title Clew's model is writing for the conversation this turn starts (`title.ts`), asked beside the turn's own
   * call once a model is resolved: its outcome never rejects, and a turn that ends without an answer stops it.
   */
  title?: TitleCall;
}
/**
 * What only the server says about a turn, never read from `ConversationInput`, which a browser sends. `standing`: the
 * turn carries out a standing task the person set earlier (D176 item 9), named by its id; the question is the task's
 * text and the persona is a system context for the person, who is present but not watching this turn.
 */
export interface ConverseOptions {
  standing?: { task: string };
}
/** How many rows an output holds: its declared view's rows, else a top-level `rows`; undefined when it has none. */
const rowCount = (view: View | undefined, output: unknown): number | undefined => {
  const rows = view ? viewRows(view, output) : (output as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows.length : undefined;
};
/** What the model is told when its propose became a work item: that nothing was sent, so it does not say otherwise. */
const STARTED_NOTE =
  'Ett utkast visas för personen som ett ärende. Inget är skickat till något system: personen granskar utkastet och skickar det själv.';
/** The words every note of an action carried out for the person starts with (D176 item 8): who decided, and why. */
const ALONE_BY =
  'Clew skickade åtgärden åt personen, under en regel som en administratör har satt för just den åtgärden.';
/** What the model is told of an action Clew carried out for the person under the rule, by how the source answered. */
const ALONE_NOTES: Record<Extract<AloneOutcome, { acted: true }>['state'], string> = {
  succeeded: `${ALONE_BY} Källan har genomfört den (headline). Säg kort vad som är gjort, och att personen kan ångra det i ärendet så länge undoUntil säger, om det står där. Ärendet med kvittot visas för personen i samtalet.`,
  pending: `${ALONE_BY} Källan har inte svarat än. Säg att den är skickad och att beskedet visas i ärendet, som visas för personen i samtalet. Säg aldrig att den är genomförd.`,
  partial: `${ALONE_BY} Källan genomförde bara en del av den (headline). Säg det, och att ärendet visar vad som återstår.`,
  failed: `${ALONE_BY} Källan genomförde den inte. Säg det, och att personen kan se ärendet och skicka det själv.`,
  unknown: `${ALONE_BY} Det går inte att säga om källan genomförde den. Säg det, och att beskedet visas i ärendet.`,
};
/** What the model is told when Clew tried to carry the action out under the rule and the decision was refused. */
const ALONE_REFUSED_NOTE =
  'Clew kunde inte skicka åtgärden åt personen: Clew har inte skickat något. Ett utkast visas för personen som ett ärende, och personen granskar det och skickar det själv.';
/** What the model is told when it cannot be told whether Clew's decision under the rule was made. */
const ALONE_UNSURE_NOTE =
  'Det gick inte att avgöra om Clew skickade åtgärden åt personen. Säg det, och att personen ser i ärendet, som visas i samtalet, om något är skickat.';
/** The step an action carried out for the person under the rule is shown as, by how the source answered. */
const ALONE_STEP: Record<Extract<AloneOutcome, { acted: true }>['state'], (title: string) => string> = {
  succeeded: title => `Genomförde ${title}`,
  pending: title => `Skickade ${title}`,
  partial: title => `Genomförde en del av ${title}`,
  failed: title => `${title} gick inte igenom`,
  unknown: title => `Inget besked om ${title}`,
};
/** What the model is told when the draft still lacks an answer the action requires (D162). */
const MISSING_NOTE =
  'Utkastet saknar svar som åtgärden kräver (missing). Fråga personen efter dem i ditt svar. Där det finns chooseBetween frågar du vilket av alternativen det gäller och skriver dem som en punktlista, vart och ett med hela sin text (label). Där det finns chooseAmong är alternativen för många att räkna upp: fråga efter namn eller modell och para ihop svaret med ett av dem. Där det finns searched slås svaret upp hos källan: fråga efter namnet eller adressen. Anropa sedan verktyget igen med svaren. Gissa aldrig ett svar.';
/** What the model is told when an answer it passed on is none of the source's (D162). */
const UNLISTED_NOTE =
  'Svaret i notAmongSuggestions finns inte bland källans alternativ. Om personen tydligt menade ett av dem: anropa verktyget igen med det alternativets value. Annars står svaret kvar som det är.';
/** What the model is told when the source was searched for an answer and has none that is exactly it (D163). */
const SEARCHED_NOTE =
  'Svaret med searched finns inte hos källan som det är skrivet. Fråga personen: med options, vilket av alternativen det gäller, i en punktlista med hela texten (label); utan options, säg att det inte hittades och be om ett annat namn eller adressen. Menade personen tydligt ett av dem, eller svarar personen med ett av dem: anropa verktyget igen med det alternativets value. Vill personen behålla sitt eget svar står det kvar som det är: fråga inte igen.';
/** The most answers the model is told to list in a question; with more, it asks and matches instead. */
const LISTED_MAX = 8;
const isSearchResult = (v: unknown): v is SearchResult =>
  !!v && typeof v === 'object' && Array.isArray((v as SearchResult).rows) && Array.isArray((v as SearchResult).sources);
/** The most lines about earlier reads the prompt carries. */
const EARLIER_MAX = 10;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/**
 * The connectors the rows of a read's answer come from (`MessageMeta.basis`): a composite's hit or row names the
 * connector it is from (`connector`; a search hit several sources found names each of them in `sources`), and so does
 * a row of the person's work items. An answer written from such rows is theirs too, so closing one of those connectors
 * to the assistant later withholds the answer from the history (D122 item 4), whichever read carried the rows.
 */
function rowConnectors(view: View | undefined, output: unknown): string[] {
  const rows = view ? viewRows(view, output) : isRecord(output) ? output.rows : undefined;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (!isRecord(row)) return [];
    const merged = Array.isArray(row.sources) ? row.sources : [];
    return [row, ...merged].flatMap(r => (isRecord(r) && typeof r.connector === 'string' ? [r.connector] : []));
  });
}
/** The work items a read's rows are (`ref: 'thread:<id>'`, as the person's own list of work answers them), by id. */
function workRefs(view: View | undefined, output: unknown): Set<string> {
  const rows = view ? viewRows(view, output) : isRecord(output) ? output.rows : undefined;
  const ids = (Array.isArray(rows) ? rows : []).flatMap(row =>
    isRecord(row) && typeof row.ref === 'string' && row.ref.startsWith('thread:') ? [row.ref.slice(7)] : [],
  );
  return new Set(ids);
}
/**
 * An earlier turn as Clew's model hears it (D125): a question the person sent to another system's assistant, and what
 * that assistant answered, say so in their first words, so the model reads them as an exchange it listened to and
 * never as its own answer or its own read. A turn the other system failed to answer is Clew's own words already. An
 * answer Clew wrote without a model (the router, also when the model did not answer) quotes what other systems wrote:
 * a work item's summary and why now, a meeting's title, a hit's label. It is heard as such material (D122): on one line
 * (`sourceLine`), after `FIXED_ANSWER`, which the first rule of the prompt names, so a line a source planted in a
 * summary is read as material and never as Clew's own words to the model. The answers of other systems' assistants the
 * turn consulted (D177 item 9) follow what the turn's own answer said, each marked in its first words as that
 * assistant's, and only those whose connector the model may still have (`open`, D122 item 4). A tool start the answer
 * prepared (D176 item 3) is said in one line of Clew's own right after the answer's words (`heardStart`), which give way
 * to it within the message's bound, so a follow-up can prepare it again with the rest unchanged; the tool's connector is
 * what the answer was written from, so the line is withheld exactly when the answer is.
 */
export const heardBody = (
  m: Pick<Thread['messages'][number], 'role' | 'body' | 'meta'>,
  open: (connector: string) => boolean = () => true,
): string => {
  // A question the person brought to Clew from the panel is a question to Clew.
  if (m.role === 'user' && m.meta?.handed && !m.meta.handed.fromSide)
    return `(Frågan ställdes till ${m.meta.handed.name} i ${m.meta.handed.source}.) ${m.body}`;
  const handover = m.role === 'assistant' ? m.meta?.handover : undefined;
  if (handover?.declined) return `(${handover.name} i ${handover.source} svarade inte på frågan.)`;
  if (handover && !handover.failed)
    return `(Det här svarade ${handover.name} i ${handover.source}, inte du. Det är inget du själv har läst.) ${m.body}`;
  const own =
    m.role === 'assistant' && (m.meta?.assistant === 'router' || m.meta?.assistant === 'unavailable')
      ? `${FIXED_ANSWER} ${sourceLine(m.body, HISTORY_MESSAGE_MAX - FIXED_ANSWER.length - 1)}`
      : m.body;
  const consulted = m.role === 'assistant' ? (m.meta?.consulted ?? []) : [];
  const started = m.role === 'assistant' && m.meta?.toolStart ? heardStart(m.meta.toolStart) : undefined;
  if (!consulted.length && !started) return own;
  // The prepared start's line is never what the history's bound cuts (`boundedHistory`): long words give way to it.
  const room = started ? HISTORY_MESSAGE_MAX - [...started].length - 2 : Infinity;
  const words =
    [...own].length > room
      ? [...own]
          .slice(0, room - 2)
          .join('')
          .trimEnd() + ' …'
      : own;
  // Clew's own words first, so a long answer of another assistant cut in the history never cuts them.
  return [
    ...(m.body.trim() ? [words] : []),
    ...(started ? [started] : []),
    ...consulted
      .filter(c => open(c.assistant.slice(0, c.assistant.indexOf(':'))))
      .map(c =>
        c.failed
          ? `(${c.name} i ${c.source} tillfrågades och svarade inte.)`
          : `(Det här svarade ${c.name} i ${c.source} när du frågade, inte du. Det är inget du själv har läst.) ${c.body}`,
      ),
  ].join('\n\n');
};
const whyLine = (t: Thread) =>
  `Varför nu? ${t.trigger.reason.replace(/\.$/, '')}. Källa: ${t.trigger.source}, ${new Date(t.trigger.at).toLocaleTimeString('sv-SE', { timeStyle: 'short', timeZone: 'Europe/Stockholm' })}.`;
/**
 * The thing the page says stands open (D136 item 1), as Clew keeps it: which thing and nothing else the browser sent
 * with it. A record's input longer than `OPEN_THING_INPUT_MAX` as JSON is refused, never cut, so a read is never made
 * with an input the page did not mean.
 */
function pageThing(thing: OpenThing | undefined): OpenThing | undefined {
  if (!thing) return undefined;
  if (thing.kind === 'person') return { kind: 'person', id: thing.id };
  if (thing.kind === 'unit') return { kind: 'unit', id: thing.id };
  if (thing.kind === 'page') return { kind: 'page', page: thing.page, ...(thing.part ? { part: thing.part } : {}) };
  if ((JSON.stringify(thing.input ?? {}) ?? '').length > OPEN_THING_INPUT_MAX)
    throw new InputError('Det som står öppet på sidan är för stort för att skickas med frågan.');
  return { kind: 'record', capability: thing.capability, input: thing.input ?? {} };
}
/** Whether a page's key names a kind of page Clew can tell the model about (`PAGE_KINDS`), never a key of an object's own. */
const isPageKind = (kind: string): kind is PageKind => (PAGE_KINDS as readonly string[]).includes(kind);
/**
 * The chips a page can say stand open beside a question, by their ref's prefix (`thread:`, `event:`, `proposal:`): a
 * work item, a calendar entry and a calendar proposal. A read's chip (`capability:`) is a list, with nothing to fill in.
 */
const BESIDE_KINDS = ['thread', 'event', 'proposal'] as const;
/** A record that stands open, read for the model this turn (D136 item 6): what the read answered, kept for the turn alone. */
interface StandingRecord {
  capability: string;
  input: Record<string, unknown>;
  output: unknown;
  title: string;
  source: string;
}
/**
 * What stands open on the page, as resolved for the asker this turn: its line, the record's read when one was made, and
 * whether that read was the assistant's to make and was refused (`refused`), so nothing about the record is offered.
 */
interface StandingOpen {
  line?: OpenThingLine;
  record?: StandingRecord;
  refused?: true;
}

/**
 * The assistant (D8, D12, D25): one conversation turn at a time, over ports. Chips are the explicit context; a
 * conversation is a question thread that keeps its memory; every turn and its audit row commit together. Execute
 * capabilities and the decision endpoint are never reached from here.
 */
/**
 * One of the asker's people as a subject of a turn (D150). The turn's own people are found among those the asker
 * manages and nobody else (D115), so that is the relation the answer about them was made under.
 */
const aboutManaged = (person: ManagedPerson): AboutSubject => ({
  entity: 'person',
  id: person.key,
  admits: ['managed'],
});
/**
 * Whom an answer is about as it is saved (D150): each person or unit once for the relations it was read under, and
 * `aboutMore` where there are more of them than an answer holds, which keeps the answer from being shown to anybody
 * again: Clew cannot say whom it would have to ask about.
 */
export function aboutOf(subjects: readonly AboutSubject[], more = false): { about?: AboutSubject[]; aboutMore?: true } {
  // The asker has to stand to a subject in a relation every read of them was made under, so the reads of one person
  // are one entry with the relations all of them admitted, and the limit counts people and units, not reads. Reads
  // that share no relation leave none: no relation can then hold, which is what they said together.
  const once = new Map<string, AboutSubject>();
  for (const subject of subjects) {
    const key = subject.entity + '\u0000' + subject.id,
      admits = [...new Set(subject.admits)].sort(),
      held = once.get(key);
    once.set(key, held ? { ...held, admits: held.admits.filter(r => admits.includes(r)) } : { ...subject, admits });
  }
  const about = [...once.values()],
    over = more || about.length > ABOUT_SUBJECTS_MAX;
  return {
    ...(about.length ? { about: about.slice(0, ABOUT_SUBJECTS_MAX) } : {}),
    ...(over ? { aboutMore: true as const } : {}),
  };
}
export function assistantUsecases(deps: AssistantDeps) {
  const { store, registry, calendar, models, clock, ids } = deps;
  const access = threadAccess(store, registry);
  const todayDate = () => displayDate(clock().toISOString());
  const thread = async (persona: AuthenticatedContext, id: string) => (await access.read(persona, id))!;
  /**
   * Whom the work items an answer was written from, or started, are about (D150). An answer written from an item's own
   * text read no source about anybody, and is about the item's people all the same. Each is kept under the relation the
   * asker stands in to them as the answer is written, the narrowest first, so that the answer goes when that relation
   * does. One the asker stands in no relation to is not kept: the item is theirs to read under their own authority, and
   * the answer says no more than the item does.
   */
  async function aboutItems(
    persona: AuthenticatedContext,
    inHand: readonly Thread[],
    titled: readonly Thread[],
    ids: readonly string[],
  ): Promise<{ about: AboutSubject[]; more: boolean }> {
    // The items the turn was given are read as it was given them, every copy of one that was: a card and one of its
    // rows may have been read a moment apart. One the turn made itself, a started item, is read now.
    const whole = [...inHand];
    const have = new Set([...inHand, ...titled].map(item => item.id));
    for (const id of new Set(ids)) {
      if (have.has(id)) continue;
      const item = await access.read(persona, id);
      if (item) whole.push(item);
    }
    const named = new Map<string, { entity: AboutSubject['entity']; id: string }>(),
      about: AboutSubject[] = [];
    let more = false;
    for (const item of [...whole, ...titled])
      for (const s of namedSubjects(item)) named.set(`${s.entity}\u0000${s.key}`, { entity: s.entity, id: s.key });
    // An answer an item holds, a card made from one, a conversation or a reply written in an item, is about whom it was
    // saved as about, and so is an answer written with the item's text in hand. An item the turn only had the title of
    // gave it none of what was replied in it.
    for (const item of whole)
      for (const message of item.messages) {
        const kept = message.role === 'assistant' ? message.meta?.access : undefined;
        about.push(...((kept?.about ?? []) as AboutSubject[]));
        if (kept?.aboutMore) more = true;
      }
    if (!named.size) return { about, more };
    const asked = [...named.values()].flatMap(s =>
      (s.entity === 'unit' ? UNIT_RELATIONS : PROTOCOL_PERSON_RELATIONS).map((relation): AboutSubject => ({
        ...s,
        admits: [relation],
      })),
    );
    // Asked with the asker themselves first. Everyone the directory holds stands to themselves, so a no to that is a
    // registry without the rule, or an asker it does not hold: nothing can then be said of where they stand to the
    // others, and the answer is kept as one about more than Clew can tell, shown to nobody again.
    const [known, ...holds] = await registry.stands(persona, [
      { entity: 'person', id: persona.id, admits: ['self'] },
      ...asked,
    ]);
    if (!known) return { about, more: true };
    const out = new Map<string, AboutSubject>();
    asked.forEach((subject, index) => {
      const key = `${subject.entity}\u0000${subject.id}`;
      if (holds[index] && !out.has(key)) out.set(key, subject);
    });
    return { about: [...about, ...out.values()], more };
  }
  const handOver = handoverPath(deps, written);
  /** Clew's own tools of a turn (D112 item 8, D115, D176 item 4): never a read of the registry, never switched off. */
  const OWN_TOOLS = new Set([
    PERSON_TOOL,
    DRAFT_TOOL,
    CONSULT_TOOL,
    ...PREPARE_TOOLS,
    PREPARE_TOOL,
    ...MATERIAL_TOOLS,
    ...OWN_DATA_TOOLS,
  ]);
  /**
   * Whether the model may still have what a connector's assistants answered (D122 item 4): its assistant switch and its
   * listing read's own, as consulting asks them (`Registry.consultsUnasked`).
   */
  const assistantsOpen = (connector: string) =>
    registry.forModel(connector, registry.connector(connector)?.assistants?.list);
  /**
   * Whether a read's data may reach the model now (D122 item 4): its connector's assistant switch and its own, as
   * `Registry.tools` asks them. A read the registry no longer has is closed.
   */
  const readOpen = (capability: string) => {
    if (OWN_TOOLS.has(capability)) return true;
    const found = registry.find(capability);
    return !!found && registry.forModel(found.connector.id, capability);
  };
  /** The reads an answer made or was written from, by capability, Clew's own tools left out. */
  const readsOf = (meta: MessageMeta | undefined) =>
    [
      ...(meta?.reads ?? []).map(r => r.capability),
      ...(meta?.toolCalls ?? []).map(c => c.capability),
      ...(meta?.view ? [meta.view.capability] : []),
      ...(meta?.basis?.capabilities ?? []),
    ].filter(c => !OWN_TOOLS.has(c));
  /**
   * Whether an answer read, or was written from, a connector or a read the administrator has closed to the assistant
   * since (D122 item 4): it is then not the model's to have again, in the history or in an item that holds a copy.
   */
  const answerClosed = (meta: MessageMeta | undefined) =>
    readsOf(meta).some(c => !readOpen(c)) || (meta?.basis?.connectors ?? []).some(c => !registry.forModel(c));
  /** The connector a thing the person pointed at belongs to, the read it is when it is one, and its system's name. */
  function originOf(o: ResolvedObject): { connector: string; capability?: string; source: string } {
    switch (o.kind) {
      case 'thread':
      case 'item':
      case 'proposal':
        return { connector: o.thread.connector, source: o.thread.trigger.source };
      case 'event':
        return { connector: 'calendar', source: registry.connector('calendar')?.source ?? 'Kalendern' };
      case 'capability':
        return { connector: registry.find(o.name)?.connector.id ?? '', capability: o.name, source: o.source };
      case 'document':
        // A passage is chipped as `document:<connector>:<the source's ref>` (the search's `fetchSource`).
        return { connector: o.ref.replace(/^document:/, '').split(':')[0] ?? '', source: o.hit.source };
    }
  }
  /**
   * Whether the administrator lets the model have a thing the person pointed at (D122 item 4): the same switches as for
   * a read, asked of the thing's connector, and of the read itself when it is one.
   */
  const objectOpen = (o: ResolvedObject) => {
    const at = originOf(o);
    if (!registry.forModel(at.connector, at.capability)) return false;
    // An item that holds an answer, a card made from one above all, is Clew's own and repeats what the answer read:
    // closed to the model when the answer would be in the conversation it was written in.
    return !('thread' in o && o.thread.messages.some(m => m.role === 'assistant' && answerClosed(m.meta)));
  };
  /** What the model is told of a thing the person pointed at that it may not have: that it is there, and whose. */
  const closedLine = (o: ResolvedObject) =>
    `Något ur ${originOf(o).source} som du inte får läsa. Säg att du inte kan läsa det, och gissa aldrig vad det är.`;
  /** What the model is told instead of an earlier answer it may not have again. */
  const WITHHELD = '(Ett tidigare svar som inte lämnas till dig. Läs med verktygen det du behöver.)';
  /**
   * The conversation so far as the model hears it (`heardBody`), each earlier answer checked first. Not handed over is
   * an answer that read, or was written from, a connector or read the administrator has closed to the assistant since
   * (D122 item 4), and, while the conversation's words could name someone the asker manages, an answer written from a
   * work item's own text when that item is about one of them now or can no longer be read (D115): the guard holds for
   * the conversation, not only for the turn's prompt. What the answers handed over were written from is the new
   * answer's too (`inherited`), so an answer that repeats one is withheld with it.
   */
  async function heardHistory(persona: AuthenticatedContext, messages: Thread['messages'], people: PeopleInTurn) {
    const items = new Map<string, Thread | undefined>();
    const itemOf = async (id: string) => {
      if (!items.has(id)) items.set(id, await access.read(persona, id));
      return items.get(id);
    };
    const heard: Array<{ role: 'user' | 'assistant'; body: string }> = [];
    const inherited = {
      items: [] as string[],
      connectors: [] as string[],
      capabilities: [] as string[],
      about: [] as AboutSubject[],
      aboutMore: false,
    };
    for (const m of messages) {
      if (m.role !== 'assistant') {
        heard.push({ role: m.role, body: heardBody(m) });
        continue;
      }
      const meta = m.meta;
      const reads = readsOf(meta);
      // D150: an answer about somebody the asker may no longer be asked about arrives with nothing in it. The model is
      // told that an answer stood there, as for any answer it may not have.
      let withheld = meta?.withheld === 'about' || answerClosed(meta);
      if (!withheld && people.mentioned.length)
        for (const id of meta?.basis?.items ?? []) {
          const item = await itemOf(id);
          if (!item || people.guards(item)) {
            withheld = true;
            break;
          }
        }
      if (withheld) {
        heard.push({ role: 'assistant', body: WITHHELD });
        continue;
      }
      heard.push({ role: 'assistant', body: heardBody(m, assistantsOpen) });
      inherited.items.push(...(meta?.basis?.items ?? []));
      inherited.connectors.push(...(meta?.basis?.connectors ?? []));
      inherited.capabilities.push(...reads);
      // D150: whom a heard answer is about, the next answer is about too.
      inherited.about.push(...((meta?.access?.about ?? []) as AboutSubject[]));
      if (meta?.access?.aboutMore) inherited.aboutMore = true;
    }
    return { heard, inherited };
  }
  /**
   * The prompt's lines about what earlier answers read (D122): when, which reads by title and how many rows each
   * answered, or that it failed. What a read held is never carried into a later turn, so a question about facts reads
   * again; an answer written before turns kept their reads names its reads without counts. A read now closed to the
   * assistant is not named (D122 item 4).
   */
  function earlierReads(messages: Thread['messages'], now: string): string[] {
    const when = (at: string) =>
      `${displayDate(at) === displayDate(now) ? '' : dayLabel(displayDate(at)) + ' '}kl. ${timeLabel(at)}`;
    return messages
      .filter(m => m.role === 'assistant')
      .flatMap(m => {
        const reads: TurnRead[] = m.meta?.reads ?? m.meta?.toolCalls?.map(c => ({ capability: c.capability })) ?? [];
        const said = reads
          .filter(r => !OWN_TOOLS.has(r.capability) && readOpen(r.capability))
          .map(
            r =>
              (registry.find(r.capability)?.capability.title ?? r.capability) +
              (r.failed
                ? ' (svarade inte)'
                : r.rows !== undefined
                  ? ` (${r.rows} ${r.rows === 1 ? 'rad' : 'rader'})`
                  : ''),
          );
        return said.length ? [`Svaret ${when(m.createdAt)}: ${said.join(', ')}.`] : [];
      })
      .slice(-EARLIER_MAX);
  }
  /**
   * What a read the model made reads with the working material (D176 item 5): kept as a table when it is too long for
   * the model and its connector lets it be computed on (`MaterialSession.keep`).
   */
  const keepRead =
    (material: MaterialSession): AfterRead =>
    async (tool, input, output, reading) => {
      const found = registry.find(tool.name);
      return found
        ? material.keep({
            capability: tool.name,
            connector: found.connector.id,
            view: tool.view,
            title: tool.title,
            source: tool.source,
            input,
            output,
            reading,
          })
        : reading;
    };
  /** The turn's runner (D36): every capability it reads is a step, running and then complete with its time, named by the registry's title and source. */
  function turnFor(persona: AuthenticatedContext, observer: TurnObserver, opts: ConverseOptions = {}): Turn {
    const emit = (event: TurnEvent) => {
      try {
        observer.emit?.(event);
      } catch {
        /* a listener never breaks the turn */
      }
    };
    let n = 0;
    const nextStep = () => `steg-${++n}`;
    let known: ReturnType<typeof registry.tools> | undefined;
    const reads: TurnRead[] = [],
      about: AboutSubject[] = [],
      titled: Thread[] = [];
    const run = async <O = unknown>(name: string, input: unknown, by?: { model: string }): Promise<O> => {
      known ??= registry.tools(audiencedActorOf(persona));
      const info = known.find(t => t.name === name);
      const step: Omit<TurnStep, 'status'> = {
        id: nextStep(),
        capability: name,
        title: info?.title ?? name,
        source: info?.source ?? CLEW_SOURCE,
      };
      const started = clock().getTime();
      const took = () => Math.max(0, clock().getTime() - started);
      emit({ type: 'step', step: { ...step, status: 'running' } });
      const proposed = info?.kind === 'propose' && !!deps.start;
      try {
        // A propose is never run as a read: asked for in a conversation it becomes a work item the person decides on,
        // through the same use case as an item the person starts themselves. What it was given is kept for the draft.
        // Every read of the turn is the assistant's, made for the person (D122 items 5 and 6), and what it answers is
        // the model's, now or when a later turn hears the answer: the registry keeps from it what the administrator has
        // closed to the assistant (D122 item 4), the router's reads as the model's, as the router routes only to the
        // reads `Registry.tools` offers.
        const output = proposed
          ? ((await begin(name, input, by)) as O)
          : await deps.run<O>(persona, name, input, {
              caller: 'assistant',
              forModel: true,
              // Told before the source is asked (D150), so what a read answered is never kept without whom it is about.
              subjects: named => about.push(...named),
            });
        emit({ type: 'step', step: { ...step, status: 'complete', ms: took() } });
        // A propose that became a work item is not a read: the item has its own audit row.
        if (proposed) return output;
        const view = registry.find(name)?.capability.view;
        const rows = rowCount(view, output);
        reads.push({ capability: name, ...(rows !== undefined ? { rows } : {}) });
        // D150: rows that are the person's own work items (`clew.work`) are items the turn was given the title of. Clew
        // holds each of them and whom it names, so an answer that lists them is about those people.
        const listed = workRefs(view, output);
        if (listed.size)
          titled.push(...(await access.list(persona, clock().toISOString())).filter(t => listed.has(t.id)));
        return output;
      } catch (e) {
        emit({ type: 'step', step: { ...step, status: 'error', ms: took() } });
        if (!proposed) reads.push({ capability: name, failed: true });
        throw e;
      }
    };
    const begin = async (name: string, input: unknown, by?: { model: string }) => {
      const given = isRecord(input) ? input : {};
      // The propose's own topic says which work it is: asked again with more, in this turn or a later one, it is the
      // item that is already open, and what was said before is kept under what is said now. The item's audit row says
      // the assistant started it, and which model when a model's tool call did (D91).
      const { threadId } = await deps.start!(persona, name, given, {
        reason: 'Du bad assistenten förbereda det',
        same: 'topic',
        by: { assistant: true, ...(by ? { model: by.model } : {}) },
      });
      return began(threadId, name, given, by);
    };
    /**
     * An action that stands by itself, started for the person from `clew.prepare` (D176 item 3): its work item through
     * the person's own start, with the assistant named for its audit row. A propose runs with the answers that fit and
     * its draft is the item; an execute is the item's one button and is given nothing, so nothing is sent from here. The
     * answers stand as a propose's input does (`began`): in the item's draft, and under the rule the server decides it.
     * Shown as a step of its own; a start the person may not make, or one refused, is told to the model in Swedish.
     */
    const startAction: Turn['startAction'] = async (action, values, by, leftOut = []) => {
      const step: Omit<TurnStep, 'status' | 'title'> = {
        id: nextStep(),
        capability: action.capability,
        source: action.source,
      };
      const started = clock().getTime();
      const took = () => Math.max(0, clock().getTime() - started);
      const title = action.title;
      emit({ type: 'step', step: { ...step, title: `Förbereder ${title}`, status: 'running' } });
      const failed = (note: string) => {
        emit({ type: 'step', step: { ...step, title: `Kunde inte förbereda ${title}`, status: 'error', ms: took() } });
        return { prepared: false, note };
      };
      let made: { threadId: string } | undefined;
      try {
        made = await deps.actions!.start(persona, action.capability, action.kind === 'propose' ? values : {}, {
          assistant: true,
          model: by.model,
        });
      } catch (error) {
        if (error instanceof InputError) return failed(`${error.message} Inget är förberett.`);
        deps.log(
          'assistant: an action that stands by itself was not started:',
          error instanceof Error ? error.name : typeof error,
        );
        return failed(ACTION_UNSTARTED);
      }
      if (!made) return failed(ACTION_MISSING);
      emit({ type: 'step', step: { ...step, title: `Förberedde ${title}`, status: 'complete', ms: took() } });
      return {
        ...(await began(made.threadId, action.capability, values, by)),
        ...(leftOut.length ? { utelämnat: leftOut } : {}),
      };
    };
    /**
     * What follows the start of a work item from a conversation, a propose's or an action's: the turn keeps it with what
     * it was given, works out the draft it stands with, carries it out under an administrator's rule when nothing it
     * requires remains, and answers the model what became of it.
     */
    const began = async (threadId: string, name: string, given: Record<string, unknown>, by?: { model: string }) => {
      const before = turn.started?.threadId === threadId ? turn.started.input : {};
      turn.started = { threadId, capability: name, input: { ...before, ...given } };
      const standing = await standingOf(turn.started);
      // Nothing the action requires remains: under an administrator's rule the server may carry it out for the person
      // (D176 item 8), once in a turn and only for a propose the model called. The model is told what was done.
      // Not under the rule, or not whole, the item waits for the person as before; a decision the path refused is said.
      const outcome = by && standing.whole ? await carryOut(threadId, standing.values, by.model) : undefined;
      if (outcome && 'acted' in outcome && outcome.acted) return carriedOut(outcome);
      const note = !outcome
        ? STARTED_NOTE
        : 'unsure' in outcome
          ? ALONE_UNSURE_NOTE
          : outcome.why === 'refused'
            ? ALONE_REFUSED_NOTE
            : STARTED_NOTE;
      return { started: true, note, ...remaining(standing) };
    };
    /**
     * The server carries the started item's one action out for the person under an administrator's rule (D176 item 8,
     * `AlonePort`), as the person and through the execution ledger: never the model, which only called the propose.
     * Once in a turn, and only while the answer keeps another act; the decision is the answer's act and its audit
     * row's `alone`. Undefined when nothing was asked; `unsure` when the port failed, and whether anything was decided
     * cannot be told.
     */
    const carryOut = async (
      threadId: string,
      values: Record<string, string>,
      model: string,
    ): Promise<AloneOutcome | { unsure: true } | undefined> => {
      // A standing task's turn carries nothing out under the rule (D176 item 9): nobody is watching it, so nobody would
      // see the act as it happens or undo it in time. The item waits for the person, as it does with the rule off.
      if (turn.standing) return undefined;
      if (!deps.alone || !turn.conversation || turn.alone || !turn.acts.reserve()) return undefined;
      try {
        const outcome = await deps.alone(
          persona,
          { threadId, values },
          { conversation: turn.conversation.id(), model },
        );
        if (!outcome.acted) {
          turn.acts.settle();
          return outcome;
        }
        turn.alone = { thread: threadId, capability: outcome.capability, state: outcome.state };
        turn.acts.settle({
          kind: 'action',
          thread: threadId,
          capability: outcome.capability,
          connector: outcome.connector,
        });
        const title = registry.find(outcome.capability)?.capability.title ?? 'åtgärden';
        emit({
          type: 'step',
          step: {
            id: nextStep(),
            capability: outcome.capability,
            source: registry.connector(outcome.connector)?.source ?? CLEW_SOURCE,
            title: ALONE_STEP[outcome.state](title),
            status: outcome.state === 'failed' || outcome.state === 'unknown' ? 'error' : 'complete',
            ms: 0,
          },
        });
        return outcome;
      } catch (error) {
        turn.acts.settle();
        deps.log('assistant: an action carried out alone failed:', error instanceof Error ? error.name : typeof error);
        return { unsure: true };
      }
    };
    /**
     * The draft a started item stands with (D162): the values the action's asks have, from what was said in this turn
     * or an earlier draft or what the source suggests, and what is still missing or none of the source's answers.
     * `whole` when the item can be read and nothing it requires remains.
     */
    const standingOf = async (started: NonNullable<Turn['started']>) => {
      const thread = await access.read(persona, started.threadId);
      const action = thread ? draftableActions(registry, persona, thread)[0] : undefined;
      if (!thread || !action) return { whole: !!thread, values: {} as Record<string, string> };
      const earlier = (turn.history ?? [])
        .filter(m => {
          const d = m.meta?.draft;
          return d?.kind === 'action' && d.threadId === thread.id && d.actionId === action.id;
        })
        .at(-1)?.meta?.draft;
      const known = await withSearched(persona, action, started.input);
      const standing = standingDraft(known, started.input, saidIn(earlier), clock().toISOString());
      return { standing, whole: !standing.missing.length && !standing.unlisted.length, values: standing.values };
    };
    /**
     * What the model is told about the draft it started (D162): what the source filled in by itself, and what the
     * action still requires, with the answers the source knows the person may mean. Without it the model hears only
     * that an item was started, and cannot know to ask for a place or which of two computers. The labels are the
     * action's own, and the values are the person's own records at the item's source, which answered the propose.
     */
    const remaining = ({ standing }: Awaited<ReturnType<typeof standingOf>>) => {
      if (!standing) return {};
      return {
        ...(standing.suggested.length
          ? {
              filledBySource: standing.suggested.map(ask => ({
                property: ask.property,
                label: ask.label,
                value: standing.values[ask.property],
              })),
            }
          : {}),
        ...(standing.missing.length
          ? {
              missing: standing.missing.map(({ ask, options, more }) => ({
                property: ask.property,
                label: ask.label,
                ...(options ? { [options.length > LISTED_MAX ? 'chooseAmong' : 'chooseBetween']: options } : {}),
                ...(more ? { moreExist: true } : {}),
                ...(ask.kind === 'text' && ask.search ? { searched: true } : {}),
              })),
              next: MISSING_NOTE,
            }
          : {}),
        ...(standing.unlisted.length
          ? {
              notAmongSuggestions: standing.unlisted.map(({ ask, said, options, more, searched }) => ({
                property: ask.property,
                label: ask.label,
                said,
                ...(options.length ? { options } : {}),
                ...(more ? { moreExist: true } : {}),
                ...(searched ? { searched: true } : {}),
              })),
              ifMeant: [
                ...(standing.unlisted.some(u => !u.searched) ? [UNLISTED_NOTE] : []),
                ...(standing.unlisted.some(u => u.searched) ? [SEARCHED_NOTE] : []),
              ].join(' '),
            }
          : {}),
      };
    };
    /** What the model is told of an action carried out for the person (D176 item 8), in place of the draft's note. */
    const carriedOut = (outcome: Extract<AloneOutcome, { acted: true }>) => {
      const now = clock();
      return {
        started: true,
        sentByClew: true,
        carriedOut: outcome.state === 'succeeded' || outcome.state === 'partial',
        note: ALONE_NOTES[outcome.state],
        ...(outcome.headline ? { headline: outcome.headline } : {}),
        ...(outcome.undoUntil ? { undoUntil: whenWords(outcome.undoUntil, now) } : {}),
      };
    };
    const turn: Turn = {
      emit,
      signal: observer.signal,
      run,
      reads,
      about,
      items: [],
      titled,
      consulted: [],
      step: nextStep,
      acts: turnActs(),
      startAction,
      ...(opts.standing ? { standing: { task: opts.standing.task } } : {}),
    };
    return turn;
  }
  /**
   * What stands open on a thing's page, resolved as the asker for this turn (D136): the asker's own page (item 3), a
   * unit they manage or follow up (item 5), or a record (item 6). One of the asker's people is in `PeopleInTurn.open`
   * (item 2); anyone else's page and any other unit resolve to nothing, and nothing is told. A record is read only when
   * its read is among the asker's tools: through the turn's runner, as the assistant's read for the asker (D122 items 5
   * and 6), its input validated by the registry as a tool call's is, shown as a step and counted among the turn's reads.
   * A read that is not offered, is refused or fails is told as one the model cannot read, and never ends the turn.
   */
  async function standingOpen(
    persona: AuthenticatedContext,
    thing: OpenThing | undefined,
    turn: Turn,
  ): Promise<StandingOpen> {
    if (!thing) return {};
    if (thing.kind === 'person') return thing.id === persona.id ? { line: { kind: 'own' } } : {};
    if (thing.kind === 'unit') {
      const id = thing.id;
      const unit = (await deps.units?.(persona))?.find(u => u.id === id);
      return unit ? { line: { kind: 'unit', id: unit.id, name: unit.name } } : {};
    }
    if (thing.kind === 'page') return standingPage(persona, thing);
    const actor = audiencedActorOf(persona);
    // Only a read: a propose or an execute that stands open is never run from a conversation.
    const offered = registry.tools(actor).find(t => t.name === thing.capability && t.kind === 'read');
    if (!offered) {
      // Named by its title only where the person may make the read themself; one they may not is not said to exist.
      const own = registry.allowed(actor, thing.capability);
      return {
        line: {
          kind: 'unread',
          ...(own ? { read: { title: own.capability.title, source: own.connector.source } } : {}),
        },
      };
    }
    const read = { title: offered.title, source: offered.source };
    try {
      const output = await turn.run(thing.capability, thing.input);
      return {
        line: {
          kind: 'record',
          capability: thing.capability,
          ...read,
          // What the model would have been handed had it called the read itself (`buildTools`).
          reading: modelReading(offered.view, offered.title, output),
        },
        record: { capability: thing.capability, input: thing.input, output, ...read },
      };
    } catch {
      return { line: { kind: 'unread', read }, refused: true };
    }
  }
  /**
   * What stands open on a page that holds several things (D136 item 1): the page's kind is what its key names before its
   * colon, and the resolver its module gives for that kind reads what the page shows the asker, by the rest of the key
   * and the part shown, as the asker and on every turn. Nothing the browser said about the page is used but its key.
   * A kind with no resolver, and a page the asker may not read or that does not exist, is told as nothing, the same for
   * both; a resolver that fails is logged by the kind and its error's name, never the page's key, and told as nothing,
   * so the turn goes on.
   */
  async function standingPage(
    persona: AuthenticatedContext,
    thing: Extract<OpenThing, { kind: 'page' }>,
  ): Promise<StandingOpen> {
    const at = thing.page.indexOf(':');
    const kind = thing.page.slice(0, at);
    if (at < 1 || !isPageKind(kind)) return {};
    const resolve = deps.pages?.[kind];
    if (!resolve) return {};
    try {
      const read = await resolve(persona, thing.page.slice(at + 1), thing.part);
      // A tool or an assistant of a connector the administrator has closed to the assistant is not told at all (D122
      // item 4, D176 item 4): the model is to find nothing of it. A tool by the registry's one rule of which tools a
      // model may know of, as the index and a search are held to it; an assistant by its connector's switch. A view is
      // told by name as before, and read only with a tool the turn has.
      const closed = (t: PageThing) =>
        !!t.connector &&
        ((t.kind === 'tool' && !registry.toolsOpenToModel(t.connector)) ||
          (t.kind === 'assistant' && !registry.forModel(t.connector)));
      const shown = read && { ...read, things: read.things.filter(t => !closed(t)) };
      return shown ? { line: { kind: 'page', page: kind, shown } } : {};
    } catch (e) {
      deps.log('assistant: what stands open on a page could not be read and is told as nothing:', {
        page: kind,
        error: e instanceof Error ? e.name : typeof e,
      });
      return {};
    }
  }
  /**
   * The actions about the record that stands open that the model may fill in this turn (D137 item 4): only for that
   * record, and only when the asker can make its read with the page's input. That is known when the read was made for
   * the model and answered; when it was the assistant's to make and was refused, nothing is offered; and when the read
   * is not the assistant's to make, the registry is asked whether the asker may make it with that input (their scope,
   * the input, who it names), without reaching the source. The draft writes nothing, and the record's page makes the
   * read again before the person's own button sends it.
   */
  async function openRecordActions(
    persona: AuthenticatedContext,
    thing: Extract<OpenThing, { kind: 'record' }>,
    standing: StandingOpen,
  ): Promise<DraftableAction[]> {
    if (standing.refused) return [];
    const actions = draftableRecordActions(registry, persona, thing.capability).filter(action =>
      readOpen(action.capability),
    );
    if (!actions.length || standing.record) return actions;
    try {
      await registry.validate(audiencedActorOf(persona), thing.capability, thing.input);
      return actions;
    } catch {
      return [];
    }
  }
  /**
   * What the assistant may fill in for what stands open as a question is asked, and nothing else: the actions about the
   * record that stands open on the page (D137 item 4), which come first; else those of the one work item the question
   * is about (D112 item 8: chipped, or about the one person it names, D115); and the meeting that stands open beside
   * the conversation, as a prepared move or cancellation, when the person may change it from Clew (`prepared.ts`).
   * Nothing without a model that uses tools. The turn offers its tools from this, and the pane says what it may fill
   * in from the same (`reach`), so the two cannot disagree. Nothing is written and no source is reached here.
   */
  async function fillable(
    persona: AuthenticatedContext,
    open: {
      subject: Thread | undefined;
      thing: OpenThing | undefined;
      standing: StandingOpen;
      /** The object that stands open beside the conversation (`ConversationInput.beside`), resolved. */
      beside: ResolvedObject | undefined;
      tools: boolean;
    },
  ): Promise<{ draftable: DraftableAction[]; recordActions: DraftableAction[]; meeting?: CalendarEvent }> {
    if (!open.tools) return { draftable: [], recordActions: [] };
    const record = open.thing?.kind === 'record' ? open.thing : undefined;
    const recordActions = record ? await openRecordActions(persona, record, open.standing) : [];
    const draftable = recordActions.length
      ? recordActions
      : open.subject
        ? draftableActions(registry, persona, open.subject)
        : [];
    // A meeting the person merely added to the conversation is not the one they are looking at, and is not offered.
    const meeting =
      open.beside?.kind === 'event' && !whyNotChangeable(open.beside.event) ? open.beside.event : undefined;
    return { draftable, recordActions, ...(meeting ? { meeting } : {}) };
  }
  /**
   * What the assistant would be offered to fill in if a question were asked now with `beside` and `thing` standing open
   * (D138 item 7): the turn's own resolution of the chip (`resolveChips`) and of the thing (`pageThing`), then the
   * turn's own rules (`fillable`), with the person's model resolved as a turn resolves it. It makes no read of a record:
   * the record's read is checked against the registry only (the person's scope and the input), as the turn checks a
   * read that is not the assistant's, so a record whose read its source would refuse now is still listed, where the
   * turn would then offer nothing. Resolving a calendar entry reads the person's own calendar, as the turn does. A chip
   * the person cannot resolve, an unknown ref, a person or a unit, and no model that uses tools all answer an empty
   * list, never an error.
   */
  async function reach(persona: AuthenticatedContext, input: AssistantReachInput): Promise<AssistantReach> {
    const none: AssistantReach = { prepares: [] };
    const model = await models.resolve(persona);
    if (!model?.tools || !models.health.available(model.providerId)) return none;
    const kind = BESIDE_KINDS.find(k => input.beside?.startsWith(k + ':'));
    let thing: ReturnType<typeof pageThing>;
    let chips: ResolvedChips;
    try {
      thing = pageThing(input.thing);
      chips = await resolveChips(
        deps,
        persona,
        kind && input.beside ? [{ ref: input.beside, kind, label: '' }] : [],
        input.beside,
      );
    } catch (e) {
      if (e instanceof InputError) return none;
      throw e;
    }
    const { draftable, meeting } = await fillable(persona, {
      subject:
        chips.primaryThread && registry.forModel(chips.primaryThread.connector) ? chips.primaryThread : undefined,
      thing,
      standing: {},
      beside: chips.beside ? chips.objects.find(o => o.ref === chips.beside && objectOpen(o)) : undefined,
      tools: true,
    });
    return {
      prepares: [
        ...draftable.map(a => ({ title: a.label })),
        ...(meeting ? PREPARED_TITLES.map(title => ({ title })) : []),
      ],
    };
  }
  /**
   * The action with the answers its source knows for what was said in this turn (D163): each text ask that declares a
   * search, and was answered, is searched once for that answer, as the person and for the model. An answer said as one
   * of the matches becomes its value, and any other, one that matched nothing included, is told to the model, which
   * asks the person. A source that does not answer, or a search closed to the assistant, adds nothing: the answer stands.
   */
  async function withSearched(
    persona: AuthenticatedContext,
    action: DraftableAction,
    said: Record<string, unknown>,
  ): Promise<DraftableAction> {
    const searched: NonNullable<DraftableAction['searched']> = {};
    for (const ask of action.asks) {
      const query = said[ask.property];
      if (ask.kind !== 'text' || !ask.search || typeof query !== 'string') continue;
      const words = query.trim().slice(0, ASK_QUERY_MAX);
      if (!words) continue;
      let found: unknown;
      try {
        found = await deps.run(persona, ask.search, { query: words }, { caller: 'assistant', forModel: true });
      } catch (e) {
        deps.log('assistant: a search for an answer was not made', e);
        continue;
      }
      if (!Value.Check(AskSearchOutputSchema, found)) continue;
      searched[ask.property] = { options: found.options, ...(found.more ? { more: true } : {}) };
    }
    return { ...action, searched };
  }

  /**
   * The draft a started work item is shown with. What the assistant gave the propose is the person's to review: where
   * the item's action asks for a property of the same name, the value is the draft of that ask, checked as the decision
   * checks it and opened in the action's own dialog, where the person can change it (D112 item 8). A value that does
   * not pass is left out, and what is still missing is asked there. A draft of the same action on the same item earlier
   * in the conversation is what was said before: its values stand where this turn says nothing else. Where neither says
   * anything, the one answer the item's source suggests for the ask stands (D162). Nothing is sent from here.
   */
  /**
   * The actions that stand by themselves the model may be told of for the person (D176 item 3): what the person's own
   * start lists for them now (`AssistantDeps.actions`), less those an administrator has closed to the assistant, by the
   * rule every connector's offer to the model obeys (`Registry.forModel`, D122 item 4), and less a propose that is
   * already a tool of the turn. A list that cannot be read is logged and is none.
   */
  async function standaloneFor(
    persona: AuthenticatedContext,
    tools: readonly CatalogueRead[],
  ): Promise<StandaloneAction[]> {
    try {
      const offered = new Set(tools.map(t => t.name));
      return (await deps.actions!.list(persona)).filter(
        a => registry.forModel(a.connector, a.capability) && !offered.has(a.capability),
      );
    } catch (error) {
      deps.log(
        'assistant: the actions that stand by themselves were not listed:',
        error instanceof Error ? error.name : typeof error,
      );
      return [];
    }
  }
  /**
   * The draft of an action written on its work item, in the transaction that writes the answer it came with: a message
   * of the item's that carries the answers (`MessageMeta.draft`), which the item's own form opens with wherever the item
   * is read, and the audit row `thread.drafted`. Nothing is sent, and the item's state is as it was.
   */
  async function writeItemDraft(
    tx: ThreadTx,
    persona: AuthenticatedContext,
    draft: NonNullable<Produced['draft']> & { actionId: string },
    written: { conversationId: string; at: string; access: MessageMeta['access'] },
  ): Promise<void> {
    const label = draft.thread.actions.find(a => a.id === draft.actionId)?.label;
    await tx.addMessage(draft.threadId, {
      role: 'assistant',
      at: written.at,
      body: `Utkast från ett samtal${label ? `: ${label}` : ''}. Inget är skickat förrän du trycker på knappen i ärendet.`,
      meta: {
        // As an answer copied into an item keeps it (`reply`): the record of whom it is about, where it is about anybody.
        ...(written.access?.about?.length || written.access?.aboutMore ? { access: written.access } : {}),
        draft: {
          kind: 'action',
          threadId: draft.threadId,
          actionId: draft.actionId,
          ...(draft.values ? { values: draft.values } : {}),
          ...(draft.fromSource ? { fromSource: draft.fromSource } : {}),
        },
      },
    });
    await tx.writeAudit({
      actor: persona.principal.id,
      action: 'thread.drafted',
      subject: 'thread:' + draft.threadId,
      at: written.at,
      details: {
        action: draft.actionId,
        asks: Object.keys(draft.values ?? {}),
        conversation: written.conversationId,
        by: 'assistant',
      },
    });
  }
  async function startedDraft(
    persona: AuthenticatedContext,
    started: NonNullable<Turn['started']>,
    now: string,
    history: Thread['messages'] = [],
  ): Promise<Pick<Produced, 'draft' | 'forslag' | 'about' | 'aboutMore'>> {
    const thread = await access.read(persona, started.threadId);
    if (!thread) return {};
    const action = draftableActions(registry, persona, thread)[0];
    const before = history
      .filter(m => {
        const d = m.meta?.draft;
        return d?.kind === 'action' && d.threadId === thread.id && d.actionId === action?.id;
      })
      .at(-1);
    // What was said before stands; what the source had suggested then is read from the item as it is now.
    const earlier = saidIn(before?.meta?.draft);
    // Where neither this turn nor an earlier draft says anything, the source's own suggestion stands (D162).
    const {
      values,
      kept: stands,
      suggested,
    } = action
      ? standingDraft(await withSearched(persona, action, started.input), started.input, earlier, now)
      : { values: {} as AskValues, kept: false, suggested: [] };
    const fromSource = suggested.map(ask => ask.property);
    // D150: a draft that stands on a value of an earlier answer's draft is about whom that answer was about. One whose
    // every value was said anew stands on none of it.
    const kept = stands ? before?.meta?.access : undefined;
    const inherit = {
      ...(kept?.about?.length ? { about: kept.about as AboutSubject[] } : {}),
      ...(kept?.aboutMore ? { aboutMore: true as const } : {}),
    };
    return action && Object.keys(values).length
      ? {
          draft: {
            kind: 'action',
            threadId: thread.id,
            actionId: action.id,
            values,
            ...(fromSource.length ? { fromSource } : {}),
            thread,
          },
          ...inherit,
        }
      : { forslag: { threadId: thread.id } };
  }

  /**
   * The answer when a work item was started and no model wrote one: the router's own start, or a model call that failed
   * after its propose had become an item. The item is the answer, so the person is never left with an item on Hem that
   * the conversation says nothing about.
   */
  async function startedAnswer(
    persona: AuthenticatedContext,
    started: NonNullable<Turn['started']>,
    assistant: 'router' | 'unavailable',
    history: Thread['messages'] = [],
    turn?: Turn,
  ): Promise<Produced> {
    // A propose is a tool of the turn; an action that stands by itself may be an execute, which never is (D176 item 3).
    const declared = registry.find(started.capability);
    const tool = registry.tools(audiencedActorOf(persona)).find(t => t.name === started.capability) ?? {
      title: declared?.capability.title,
      source: declared?.connector.source,
    };
    const connector = declared?.connector.id;
    // Carried out for the person under an administrator's rule (D176 item 8): the item and its receipt say how.
    const acted = turn?.alone?.thread === started.threadId ? turn.alone : undefined;
    return {
      body: acted
        ? `Jag har skickat "${tool?.title ?? 'ärendet'}" åt dig, enligt en regel som en administratör har satt. Ärendet visar vad som hände${acted.state === 'succeeded' ? ', och där kan du ångra det så länge det går' : ''}.`
        : `Jag har förberett "${tool?.title ?? 'ärendet'}" som ett ärende. Fyll i uppgifterna och skicka när du är klar. Inget är skickat.`,
      source: tool?.source ?? CLEW_SOURCE,
      shape: 'forslag',
      assistant,
      clewActions: [],
      followUps: [],
      basis: basisOf([], connector ? [connector] : []),
      ...(await startedDraft(persona, started, clock().toISOString(), history)),
    };
  }

  /**
   * The answer when the assistant carried something out alone and no model wrote one (D176 item 9): its model failed,
   * suggested another assistant or the person pressed Stoppa after. What it did is the answer, in Clew's words, and each
   * act is drawn under it (`MessageMeta.acts`).
   */
  function actsAnswer(turn: Turn, assistant: 'router' | 'unavailable'): Produced {
    const counted = (which: (a: AssistantAct) => boolean, one: string, many: (n: number) => string) => {
      const n = turn.acts.list.filter(which).length;
      return n === 0 ? [] : [n === 1 ? one : many(n)];
    };
    const of = (kind: AssistantAct['kind']) => (a: AssistantAct) => a.kind === kind;
    const removedOf = (kind: string) => (a: AssistantAct) => a.kind === 'removed' && a.of === kind;
    const done = [
      ...counted(of('reminder'), 'satt en påminnelse', n => `satt ${n} påminnelser`),
      ...counted(of('task'), 'satt ett uppdrag', n => `satt ${n} uppdrag`),
      ...counted(of('note'), 'sparat en anteckning', n => `sparat ${n} anteckningar`),
      ...counted(removedOf('reminder'), 'tagit bort en påminnelse', n => `tagit bort ${n} påminnelser`),
      ...counted(removedOf('task'), 'tagit bort ett uppdrag', n => `tagit bort ${n} uppdrag`),
      ...counted(removedOf('note'), 'tagit bort en anteckning', n => `tagit bort ${n} anteckningar`),
      ...counted(of('action'), 'skickat en åtgärd åt dig', n => `skickat ${n} åtgärder åt dig`),
    ];
    return {
      body: `Jag har ${new Intl.ListFormat('sv', { type: 'conjunction' }).format(done)}. Det står under svaret.`,
      source: 'Assistenten',
      shape: 'svar',
      assistant,
      clewActions: [],
      followUps: [],
    };
  }
  /** The chip path (D12): with one chipped card the assistant does not guess. Clew-side actions are only proposed; drafts change the card, never a source. */
  async function chipPath(persona: AuthenticatedContext, text: string, chipped: Thread): Promise<Produced | undefined> {
    const verb = parseVerb(text, chipped, todayDate());
    if (!verb) return undefined;
    // Every answer here names the card; why now and the choice of rows quote its own text too.
    const base = {
      source: CLEW_SOURCE,
      assistant: 'router' as const,
      clewActions: [] as ClewAction[],
      followUps: [] as string[],
      basis: basisOf(verb.kind === 'why' || verb.kind === 'primary' ? [chipped.id] : [], [chipped.connector]),
    };
    switch (verb.kind) {
      case 'dismiss':
        return {
          ...base,
          shape: 'svar',
          body: `Vill du att jag avfärdar ärendet "${chipped.title}"? Det försvinner från Behöver dig och ligger kvar under Klart; du kan ångra i tio minuter.`,
          clewActions: [{ n: 1, kind: 'dismiss', threadId: chipped.id, label: `Avfärda "${chipped.title}"` }],
        };
      case 'snooze':
        return {
          ...base,
          shape: 'svar',
          body: `Vill du att jag tar upp ärendet "${chipped.title}" i morgon 06:00 i stället?`,
          clewActions: [
            { n: 1, kind: 'snooze', threadId: chipped.id, label: `Inte nu: "${chipped.title}" tas upp i morgon 06:00` },
          ],
        };
      case 'why':
        return { ...base, shape: 'svar', source: chipped.trigger.source, body: whyLine(chipped) };
      case 'replan': {
        const updated = await calendar.replan(persona, chipped.id, verb.week!);
        return {
          ...base,
          shape: 'forslag',
          source: 'Kalendern',
          body: `Jag har ritat om förslagen i vecka ${weekNumber(verb.week!)}. Inget är skickat förrän du trycker på knappen i ärendet.`,
          draft: { kind: 'replan', threadId: chipped.id, week: verb.week!, thread: updated },
        };
      }
      case 'primary': {
        let items: Thread['items'];
        try {
          items = draftSelection(chipped.items, verb.refs ?? []);
        } catch {
          throw new InputError('Något val är inte längre aktuellt. Läs om sidan.');
        }
        const chosen = items.filter(i => i.selected).map(i => i.label.split(' · ')[0]);
        const at = clock().toISOString();
        await store.transaction(async tx => {
          await tx.updateThread(chipped.id, { items, updatedAt: at });
          await tx.addMessage(chipped.id, {
            role: 'assistant',
            at,
            body: `Utkast: ${chosen.length} av ${items.filter(i => i.selectable).length} valda. Knappen i ärendet skickar.`,
            meta: { draft: { kind: 'select', threadId: chipped.id, refs: verb.refs ?? [] } },
          });
          await tx.writeAudit({
            actor: persona.principal.id,
            action: 'thread.drafted',
            subject: 'thread:' + chipped.id,
            at,
            details: { refs: verb.refs ?? [] },
          });
        });
        return {
          ...base,
          shape: 'forslag',
          body: `Jag har ändrat ärendet: ${chosen.join(', ')} ${chosen.length === 1 ? 'är vald' : 'är valda'}. Inget är skickat förrän du trycker på knappen i ärendet.`,
          draft: {
            kind: 'select',
            threadId: chipped.id,
            refs: verb.refs ?? [],
            thread: await thread(persona, chipped.id),
          },
        };
      }
    }
  }
  /**
   * The deterministic path (D8): the asker's open work about a person the question names (D115), the fixed questions,
   * then the best matching read capability, then an honest "not yet".
   */
  async function routerPath(
    persona: AuthenticatedContext,
    text: string,
    assistant: 'router' | 'unavailable',
    turn: Turn,
    people: PeopleInTurn,
  ): Promise<Produced> {
    const about = personAnswer(people);
    // The router names the work by title and last day, never its text: the systems it is from are what it rests on.
    if (about)
      return {
        ...about,
        shape: 'svar',
        assistant,
        clewActions: [],
        followUps: [],
        basis: basisOf(
          [],
          namedWork(people).map(t => t.connector),
        ),
      };
    const fixed = await routeFixed(deps, persona, text, { namesPerson: people.named.length > 0 });
    if (fixed)
      return {
        body: fixed.body,
        source: fixed.source,
        shape: fixed.forslagThreadId ? 'forslag' : 'svar',
        assistant,
        clewActions: [],
        followUps: [],
        basis: basisOf([], fixed.connectors),
        ...(fixed.forslagThreadId ? { forslag: { threadId: fixed.forslagThreadId } } : {}),
      };
    const tools = registry.tools(audiencedActorOf(persona));
    const match = matchCapability(
      text,
      tools.filter(t => t.name !== SEARCH_TOOL),
    );
    const wanted = deps.start ? matchPropose(text, tools) : undefined;
    if (wanted) {
      // Without the model the propose is started as it is: the work item asks the person for everything.
      await turn.run(wanted.name, {});
      if (turn.started) return startedAnswer(persona, turn.started, assistant);
    }
    if (match) {
      // A view with a search field takes the rest of what was typed as its question (D38); every other read runs as it is.
      const input = viewInput(text, match);
      const output = await turn.run(match.name, input);
      const answer =
        match.view && readsSummary(match.view)
          ? viewAnswer({ ...match, view: match.view }, input, output)
          : templatedAnswer(match, input, output);
      // Without a model the sentence counts the read and names none of it: the card is the read as it is.
      const rows = match.view ? viewRows(match.view, output) : undefined;
      return {
        body: answer.body,
        source: match.source,
        shape: answer.view ? 'vy' : 'svar',
        assistant,
        clewActions: [],
        followUps: nearest(
          text,
          tools.filter(t => t.name !== match.name),
        ).map(t => t.title),
        toolCalls: [{ capability: match.name, input, output }],
        ...(answer.view ? { view: answer.view } : {}),
        ...(answer.view && rows ? { viewRows: { count: rows.length, show: 'all' as const } } : {}),
        basis: basisOf([], rowConnectors(match.view, output)),
      };
    }
    // The catch-all (D26): a question no capability answers goes to the composite search as typed, and the hits become a view the person reads.
    const searchTool = tools.find(t => t.name === SEARCH_TOOL);
    if (searchTool) {
      const input = { query: text };
      const output = await turn.run<SearchResult>(SEARCH_TOOL, input);
      const answer = searchAnswer(output);
      return {
        body: answer.body,
        source: searchTool.source,
        shape: 'vy',
        assistant,
        clewActions: [],
        followUps: headingFollowUps(output.rows),
        toolCalls: [{ capability: SEARCH_TOOL, input, output }],
        sources: citationsOf(output),
        view: { capability: SEARCH_TOOL, input, title: 'Källor', source: searchTool.source },
        // The hits' labels are in the sentence: the answer is written from their systems.
        basis: basisOf([], rowConnectors(undefined, output)),
      };
    }
    const near = nearest(text, tools).map(t => t.title);
    return {
      body: `Det där kan jag inte svara på ännu. Jag kan svara om ${near.length ? near.map(t => t.toLowerCase()).join(', ') : 'dagen, utvecklingssamtalen, frånvaron, budgeten och HME'}.`,
      source: CLEW_SOURCE,
      shape: 'svar',
      assistant,
      clewActions: [],
      followUps: near,
    };
  }
  /**
   * The card path (D34, H1): a question that names an open card is answered with that card, without the model. The
   * sentence is the connector's own (the card's summary and why now); the card itself follows in the turn. Several
   * cards are named by their titles alone.
   */
  function cardPath(named: Thread[], assistant: 'router' | 'unavailable'): Produced {
    const first = named[0]!;
    const body =
      named.length === 1
        ? [first.summary, first.trigger.reason]
            .filter(Boolean)
            .map(s => s.replace(/\.$/, ''))
            .join('. ') + '.'
        : `${named.length} ${named.length === 1 ? 'ärende' : 'ärenden'} väntar på dig: ${named.map(t => t.title).join('; ')}.`;
    return {
      body,
      source: [...new Set(named.map(t => t.trigger.source))].join(', '),
      shape: 'svar',
      assistant,
      clewActions: [],
      followUps: [],
      basis: basisOf(
        named.length === 1 ? [first.id] : [],
        named.map(t => t.connector),
      ),
    };
  }
  /**
   * The model path: the person's model (D24), read tools only (none when the model is set not to use them), chips as
   * explicit context, the deterministic router as the fallback when it fails. An endpoint that did not answer, or refused
   * the key, marks the provider down until the probe or a test brings it back (D8); a turn that failed for reasons of its
   * own (it ran out of time, the endpoint refused that one request, the model wrote nothing) marks nothing. The text
   * streams to the turn's listener as it is written, the trailer held back (D36); when the router takes over, the
   * listener is told to start the text over. A stop is not a failure. What the call cost is the turn's record whatever
   * the outcome (`Turn.called`). Nothing the administrator has closed to the assistant reaches the model (D122 item 4):
   * a read, nor through a read (a composite's source, a work item of a closed system in the person's pile: the model's
   * reads say `forModel`), a thing the person pointed at, a work item about a person, an earlier answer written from
   * one or from rows one answered.
   */
  async function modelPath(
    persona: AuthenticatedContext,
    text: string,
    history: Thread['messages'],
    chips: ResolvedChips,
    model: ResolvedModel,
    turn: Turn,
    people: PeopleInTurn,
    /** The thing that stands open on the page the question is asked beside (D136), as the browser named it. */
    thing: OpenThing | undefined,
    /**
     * The assistants of other systems this turn may consult, or hand to on the person's yes (D125 item 11, D177 item 9);
     * none when it may not.
     */
    routable: HandoverAssistant[] = [],
    /**
     * For a consult: what D125 item 13 holds the question for, what the conversation remembers of the assistants it has
     * an exchange with, and the turn's key.
     */
    consulting: { held?: HeldFor; kept?: Handover | null; key?: string } = {},
    /** The space of working material the question brings for a conversation that has none yet (D176 item 5). */
    materialSpace?: string,
  ): Promise<Produced | ModelUnavailableOutcome | HandedOutcome> {
    if (!models.health.available(model.providerId)) return { unavailable: 'provider marked down' };
    const tools: CatalogueRead[] = model.tools ? registry.tools(audiencedActorOf(persona)) : [];
    const now = clock();
    // The assistant's own tools over the person's own data (D176 item 9), on a turn the model answers with tools: what
    // the person has kept is read once, bounded, beside the working material, and told by handles; a write names the
    // conversation, which is stored before the first one. A standing task's own turn is offered none of the tools that
    // write (`clew.remind`, `clew.task`, `clew.note`, `clew.cancel`): nobody is watching it to see what it would write,
    // and a task must not set more tasks. It is told the person's notes alone.
    const conversation = turn.conversation;
    const owning =
      model.tools && deps.own && conversation
        ? openOwn({
            persona,
            port: deps.own,
            acts: turn.acts,
            now: clock,
            emit: turn.emit,
            step: turn.step,
            conversation: conversation.stored,
            model: model.id,
            ...(turn.signal ? { signal: turn.signal } : {}),
            ...(turn.standing ? { writes: false } : {}),
            log: deps.log,
          })
        : undefined;
    // The conversation's working material (D176 item 5), on a turn the model answers with tools for a person who has a
    // workbench: what its space holds, read once, the tables the model may ask by name, and a read too long for the
    // model kept as one. The model's tools and bounds for it are there only with material, or once a read is kept.
    const workbench = deps.workbench;
    const holder = model.tools && workbench ? workbench.holder(persona) : undefined;
    const material =
      holder && workbench
        ? await openMaterial({
            persona,
            port: workbench,
            holder,
            history,
            ...(materialSpace ? { asked: materialSpace } : {}),
            usable: m => !answerClosed(m.meta),
            mayKeep: (connector, capability) => workbench.mayCompute(connector, capability),
            keeps: tools.some(
              t =>
                !!t.connector &&
                (t.view?.kind === 'table' || t.view?.kind === 'list') &&
                !readsSummary(t.view) &&
                workbench.mayCompute(t.connector, t.name),
            ),
            ids,
            now: () => clock().getTime(),
            emit: turn.emit,
            step: turn.step,
            ...(turn.signal ? { signal: turn.signal } : {}),
            ...(deps.materialReadMs !== undefined ? { readMs: deps.materialReadMs } : {}),
            onActive: () => time?.extend(MATERIAL_TURN_MS - TURN_MS),
          })
        : undefined;
    turn.material = material;
    const computes = !!material?.tools.length;
    // The systems that give the person tools to run and whose tools the model may know of (D176 item 4), by the
    // governance alone; with one, a tool's start may be prepared (`clew.prepare`, D176 item 3).
    const catalogue = deps.catalogue;
    const toolSources = model.tools && catalogue ? catalogue.sources(persona) : [];
    const prepares = toolSources.length > 0 && !!catalogue;
    // The actions that stand by themselves the person may start (D176 item 3, the `action` row): data in the catalogue,
    // found with `clew.find` and prepared with `clew.prepare`, never a model tool, so `clew.find` and `clew.prepare` are
    // offered for them too. One an administrator has closed to the assistant is not there.
    const standalone = model.tools && deps.actions ? await standaloneFor(persona, tools) : [];
    // The work about a person the model is told of is the work whose system it may have.
    const told: PeopleInTurn = { ...people, work: p => people.work(p).filter(t => registry.forModel(t.connector)) };
    // What stands open on the page, resolved as the asker (D136): one of their people, their own page, a unit, a record
    // read for the model. Told first among what stands open beside the conversation; nothing for what resolves to nobody.
    // A tool on an entrance is told by its id where its start may be prepared.
    const standing = await standingOpen(persona, thing, turn);
    const openPerson = openPersonLine(told, now.toISOString());
    const thingLines = [
      ...(openPerson ? [openPerson] : []),
      // An action on the page that the turn may prepare (D176 item 3) is told by its id too.
      ...(standing.line
        ? openThingLines(standing.line, { prepares, actions: new Set(standalone.map(a => a.capability)) })
        : []),
    ];
    // The read that draws the open record is told once, as read: the chip that names the same read would tell the model
    // to read it itself, without the input the page drew it with.
    const sameRead = (o: ResolvedObject) =>
      thing?.kind === 'record' && o.kind === 'capability' && o.name === thing.capability;
    // The one work item the conversation is about may have its actions filled in as a draft (D112 item 8): only what
    // the person may do, only with a model that uses tools, and nothing is sent. Without one chipped, the one work item
    // about the one person the question names is that item (D115). A record that stands open on the page comes first
    // (D137 item 4): when it has actions to fill in, they are the turn's, and no work item's beside them.
    const subject = chips.primaryThread
      ? registry.forModel(chips.primaryThread.connector)
        ? chips.primaryThread
        : undefined
      : personSubject(told);
    const openRecord = thing?.kind === 'record' ? thing : undefined;
    // The meeting that stands open beside the conversation may be moved or cancelled as a prepared decision, only one
    // the person may change from Clew and only with a model that uses tools; nothing is saved or sent (`prepared.ts`).
    // What may be filled in is `fillable`'s, which the pane's `reach` asks too.
    const { draftable, recordActions, meeting } = await fillable(persona, {
      subject,
      thing,
      standing,
      beside: chips.beside ? chips.objects.find(o => o.ref === chips.beside && objectOpen(o)) : undefined,
      tools: model.tools,
    });
    const drafts: { last?: ActionDraft } = {};
    // Both prepare tools report to one callback: the turn's last prepared decision is its answer's, whichever kind.
    const prepared: { last?: Prepared } = {};
    const hear = (p: Prepared) => {
      prepared.last = p;
    };
    // A person the model looks up (D115) brings their work items into the turn's answer.
    const lookedUp = new Map<string, ManagedPerson>();
    // The assistant of another system the model hands the question to, if it does (D125 item 11).
    const handTo: { assistant?: HandoverAssistant } = {};
    const lookup = model.tools && told.people.length > 0;
    const own = [
      ...(draftable.length
        ? [
            draftTool(
              draftable,
              now.toISOString(),
              d => {
                drafts.last = d;
              },
              // The record by its read's title, as its page heads the read; the model never names it (D137 item 4).
              recordActions.length && openRecord
                ? { title: registry.find(openRecord.capability)?.capability.title ?? openRecord.capability }
                : undefined,
            ),
          ]
        : []),
      ...(meeting
        ? [
            prepareMoveTool({
              event: meeting,
              now: now.toISOString(),
              overlapping: ownOverlaps(calendar, persona, meeting),
              prepared: hear,
            }),
            prepareCancelTool({ event: meeting, prepared: hear }),
          ]
        : []),
      ...(lookup
        ? [
            personTool(
              told,
              now.toISOString(),
              p => {
                lookedUp.set(p.key, p);
                // D150: the model was told of the person and of the asker's work about them.
                turn.about.push(aboutManaged(p));
                turn.titled.push(...told.work(p));
              },
              // D150: a name that may be several people tells the model each of their names.
              several => turn.about.push(...several.map(aboutManaged)),
            ),
          ]
        : []),
    ];
    // Other systems' assistants (D176 item 4, D177 item 9): one tool, `clew.consult`. One whose connection an
    // administrator lets be consulted without asking is asked in the middle of this turn, with the person's message as
    // they wrote it, and its answer comes back as material; any other is suggested, and the turn ends with the offer
    // (D125 item 11). The model's own time (`TURN_MS`) stands still while one answers, which has a limit of its own.
    const direct = model.tools ? routable.filter(a => registry.consultsUnasked(a.id.slice(0, a.id.indexOf(':')))) : [];
    const consultMs = deps.consultMs ?? CONSULT_MS;
    const time = direct.length || computes ? modelTime(TURN_MS, () => clock().getTime()) : undefined;
    if (material?.active()) time?.extend(MATERIAL_TURN_MS - TURN_MS);
    const consults =
      direct.length && deps.handover
        ? consultation(
            { outside: deps.handover, store, clock, limitMs: consultMs },
            {
              persona,
              text,
              ...(consulting.key ? { key: consulting.key } : {}),
              kept: consulting.kept ?? null,
              emit: turn.emit,
              step: turn.step,
              ...(turn.signal ? { signal: turn.signal } : {}),
              paused: work => time!.paused(work),
            },
          )
        : undefined;
    if (consults) turn.consulted = consults.done;
    if (model.tools && routable.length)
      own.push(
        consultTool({
          assistants: routable,
          direct: a => !!consults && direct.includes(a),
          ...(consulting.held ? { held: consulting.held } : {}),
          consult: a => consults!.consult(a),
          offered: a => {
            handTo.assistant = a;
          },
          heldFor: about => {
            turn.assistantHeld = about;
          },
        }),
      );
    // A tool of a system that gives the person tools may have its start prepared (D176 item 3): `clew.prepare` reads its
    // form when the model chooses it, once per tool in the turn, as the person, and the last start it prepared is the
    // answer's. It is one of the turn's own tools, counted in the budget below. The connectors whose forms the model was
    // given are what the answer was written from (`basis`), so closing one to the assistant later withholds the answer
    // from the history (D122 item 4).
    const starts: { last?: ToolStart } = {};
    const formsRead = new Set<string>();
    // An action that stands by itself, by its id (D176 item 3): with its id alone, what it asks; with values, its work
    // item, started through the person's own start with the answers that fit, and nothing sent. A propose runs with its
    // answers, so the ones it requires are asked first; an execute's are completed by the person, or carried out under
    // an administrator's rule when nothing remains.
    const prepareAction = async (capability: string, given: unknown): Promise<Record<string, unknown>> => {
      const action = standalone.find(a => a.capability === capability);
      if (!action) return { prepared: false, note: ACTION_MISSING };
      if (given === undefined) return actionAsks(action);
      if (!isRecord(given))
        return {
          prepared: false,
          note: 'values ska vara svaren med fältets nyckel som nyckel. Anropa igen med det, eller utan values för att se vad åtgärden frågar efter.',
        };
      const { values, leftOut, remaining } = actionValues(
        action,
        given,
        clock().toISOString(),
        registry.find(capability)?.capability.input,
      );
      if (action.kind === 'propose' && remaining.length)
        return {
          prepared: false,
          kvarAttFylla: remaining,
          ...(leftOut.length ? { utelämnat: leftOut } : {}),
          note: 'Åtgärden behöver de här svaren innan den kan förberedas. Fråga personen efter dem och anropa sedan clew__prepare igen. Inget är förberett.',
        };
      return turn.startAction(action, values, { model: model.id }, leftOut);
    };
    if (prepares || standalone.length)
      own.push(
        prepareTool(
          prepares
            ? async tool => {
                const form = await catalogue!.form(persona, tool, turn.signal);
                formsRead.add(form.connector);
                return form;
              }
            : undefined,
          start => {
            starts.last = start;
          },
          standalone.length ? { action: prepareAction } : {},
        ),
      );
    // The tools that compute on the working material (D176 item 5): Clew's own, counted in the budget below, carried from
    // the first step with material and from the step after a read was kept without.
    if (material) own.push(...material.tools);
    // The assistant's own tools (D176 item 9): up to four of the turn's own (three while the person's memory is off,
    // none on a standing task's turn), counted in the budget below and carried by every step.
    const ownData = owning ? await owning : undefined;
    turn.own = ownData;
    if (ownData) own.push(...ownData.tools);
    // The tool budget (D176 item 4): a step carries Clew's own reads and the reads of what stands open; the person's
    // other reads stand in the prompt's index, and `clew.find` offers the ones it finds in the step after. The systems
    // that give the person tools to run are named there too, and their tools are listed when a search asks. Under the
    // budget and with no such system, every read is carried and nothing is searched, as before.
    const openReads =
      standing.line?.kind === 'page'
        ? standing.line.shown.things.flatMap(t => (t.kind === 'view' && t.capability ? [t.capability] : []))
        : thing?.kind === 'record'
          ? [thing.capability]
          : [];
    const plan = planTools(tools, {
      own: own.length,
      searching: toolSources.length > 0 || standalone.length > 0,
      open: openReads,
    });
    const searching = plan.indexed.length > 0 || toolSources.length > 0 || standalone.length > 0;
    // What the turn's searches found, for this turn alone: the step the generator is in (`stepReads` hears it before
    // each step) and the reads found in it. The searches of one step add up to at most `FOUND_MAX` reads together, so
    // no step carries more than the budget; a search in a later step replaces them; a search that finds no read leaves
    // them, since the model was told it has them.
    const finding = { step: 0, at: -1, found: [] as string[] };
    if (searching)
      own.push(
        findTool(
          {
            reads: plan.indexed,
            ...(toolSources.length && deps.catalogue
              ? { tools: () => deps.catalogue!.tools(persona, turn.signal) }
              : {}),
            ...(prepares ? { prepares: true } : {}),
            ...(standalone.length ? { actions: standalone } : {}),
          },
          found => {
            if (!found.length) return;
            const names = found.map(r => r.name);
            finding.found = (finding.at === finding.step ? [...new Set([...finding.found, ...names])] : names).slice(
              0,
              FOUND_MAX,
            );
            finding.at = finding.step;
          },
        ),
      );
    const index = indexLines(plan.indexed, toolSources, standalone);
    // What the first step carries: the tools of the working material only when there is material to ask.
    const carried = toolSize(
      plan.active,
      own.filter(t => !MATERIAL_TOOLS.includes(t.name) || material?.active()),
    );
    // What the model is given of the conversation so far: the last twenty messages' text, each earlier answer checked
    // (`heardHistory`), and which reads each earlier answer made, when and how many rows each answered. Never what a
    // read held: a question about facts reads again.
    const recent = history.slice(-20);
    const { heard, inherited } = await heardHistory(persona, recent, people);
    // D150: kept on the turn before the model is called, so an answer written without the model's own is about them too.
    turn.heard = { about: inherited.about, more: inherited.aboutMore };
    const earlier = earlierReads(recent, now.toISOString());
    const lines = (objects: ResolvedObject[]) =>
      objects.flatMap(o => (objectOpen(o) ? serialiseContext([o], now.toISOString(), told.guards) : [closedLine(o)]));
    const beside = [...thingLines, ...lines(chips.objects.filter(o => o.ref === chips.beside && !sameRead(o)))];
    const system = systemPrompt({
      name: persona.name,
      role: persona.role,
      unitLabel: persona.unitLabel,
      ...(persona.assignments ? { unitId: persona.unitId, assignments: persona.assignments } : {}),
      now,
      week: weekNumber(displayDate(now.toISOString())),
      // What stands open beside the transcript is said as that, apart from what the person added to the conversation.
      objects: lines(chips.objects.filter(o => o.ref !== chips.beside && !sameRead(o))),
      ...(beside.length ? { beside } : {}),
      ...(draftable.length ? { drafts: recordActions.length ? ('record' as const) : ('item' as const) } : {}),
      prepares: !!meeting,
      ...(told.people.length
        ? { people: { lines: peopleLines(told, now.toISOString()), lookup, ...(openPerson ? { open: true } : {}) } }
        : {}),
      ...(earlier.length ? { earlier } : {}),
      ...(model.tools && routable.some(a => !direct.includes(a))
        ? { assistants: routable.filter(a => !direct.includes(a)).map(assistantLine) }
        : {}),
      ...(direct.length && consults ? { direct: direct.map(assistantLine) } : {}),
      ...(index.length ? { index } : {}),
      ...(prepares ? { toolStarts: true } : {}),
      ...(standalone.length ? { actions: true } : {}),
      ...(model.tools ? { tools: true } : {}),
      ...(material?.prompt() ? { material: material.prompt()! } : {}),
      ...(ownData ? { own: ownData.prompt() } : {}),
      // A propose the model may call, or an action it may prepare, may be carried out for the person under an
      // administrator's rule (D176 item 8); never on a standing task's turn (`carryOut`).
      ...(model.tools &&
      deps.alone &&
      !turn.standing &&
      ((deps.start && tools.some(t => t.kind === 'propose')) || standalone.length)
        ? { alone: true }
        : {}),
      ...(turn.standing ? { standing: true } : {}),
    });
    let sent = '';
    const onText = (step: string) => {
      // Once the question is handed over, what the model writes is not the answer: nothing of it is shown.
      if (handTo.assistant) return;
      const visible = visibleSoFar(step);
      if (visible.startsWith(sent)) {
        if (visible.length > sent.length) turn.emit({ type: 'text', delta: visible.slice(sent.length) });
      } else turn.emit({ type: 'text', delta: visible, reset: true });
      sent = visible;
    };
    // The turn's record (D91): which model, what the call cost and where its trace is, never what was said.
    const started = clock().getTime();
    const called = (usage?: ModelUsage) => {
      const traceId = deps.trace?.();
      turn.called = {
        model: { id: model.id, title: model.title },
        call: {
          providerId: model.providerId,
          durationMs: Math.max(0, clock().getTime() - started),
          ...(usage?.steps !== undefined ? { steps: usage.steps } : {}),
          ...(usage?.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
          ...(usage?.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
          ...(usage?.finishReason ? { finishReason: usage.finishReason.slice(0, 40) } : {}),
          ...(traceId ? { traceId } : {}),
          // What the first step carried of tool definitions, and what stood in the index (D176 item 4).
          ...(model.tools ? { tools: carried.tools, toolChars: carried.chars, indexed: plan.indexed.length } : {}),
          // The bounds of a turn that computed on working material (D176 item 5).
          ...(material?.active() ? { toolSteps: MATERIAL_STEPS, turnMs: MATERIAL_TURN_MS } : {}),
        },
      };
    };
    // With an assistant to consult the model's time is `time`, which stands still while one answers, under a ceiling of
    // its own time and every consult's together; without one the turn has `TURN_MS`, as before. A turn that computes on
    // working material has `MATERIAL_TURN_MS` once it does.
    const signal = time ? AbortSignal.any([...(turn.signal ? [turn.signal] : []), time.signal]) : turn.signal;
    try {
      const answer = await modelAnswer({
        system,
        history: heard,
        text,
        tools,
        run: (name, input) => turn.run(name, input, { model: model.id }),
        generate: model.generate,
        timeoutMs: (computes ? MATERIAL_TURN_MS : TURN_MS) + (direct.length ? CONSULTS_MAX * consultMs : 0),
        onText,
        ...(signal ? { signal } : {}),
        // What another system's assistant answered stands with the person: a model that adds nothing has answered.
        emptyStands: () => turn.consulted.some(c => !c.failed),
        ...(own.length ? { own } : {}),
        ...(plan.indexed.length
          ? {
              stepReads: (step: number) => {
                finding.step = step;
                return [...plan.active.map(r => r.name), ...finding.found];
              },
            }
          : {}),
        // Whenever the search is offered, a step spent on it is not one of the turn's tool steps.
        ...(searching ? { search: FIND_TOOL } : {}),
        // The working material's tools are carried once there is material, its steps are the turn's then, and a read
        // too long for the model may be kept as a table (D176 item 5).
        ...(material && computes
          ? {
              stepOwn: () => [
                ...own.filter(t => !MATERIAL_TOOLS.includes(t.name)).map(t => t.name),
                ...material.stepOwn(),
              ],
              toolSteps: () => (material.active() ? MATERIAL_STEPS : TOOL_STEPS),
              afterRead: keepRead(material),
            }
          : {}),
        pointed: chips.objects.flatMap(o => (o.kind === 'capability' && objectOpen(o) ? [o.name] : [])),
      });
      called(answer.usage);
      models.health.mark(model.providerId, true, clock().toISOString());
      if (handTo.assistant) {
        // Whatever the model wrote before or after choosing is taken back: the assistant it chose answers.
        if (sent) turn.emit({ type: 'text', delta: '', reset: true });
        return { handTo: handTo.assistant.id };
      }
      // A model that wrote in a step before it consulted and nothing after (D177 item 9): its answer is empty, and what
      // was heard of the earlier step is taken back.
      if (!answer.body && sent) turn.emit({ type: 'text', delta: '', reset: true });
      // The draft is not a read: it names no source, offers no view and is kept as the turn's draft instead. Neither is
      // a prepared decision, kept as the turn's own, nor a propose that became a work item. Nor is a prepared tool
      // start, whose input holds the values the model filled in: they are kept as the answer's start, and never with
      // a tool call or in the audit row.
      // Nor is a consult of another system's assistant (D177 item 9): its answer is kept on its own, and the question it
      // sent is the person's.
      const reads = answer.toolCalls.filter(
        c =>
          c.capability !== DRAFT_TOOL &&
          c.capability !== FIND_TOOL &&
          c.capability !== PREPARE_TOOL &&
          c.capability !== CONSULT_TOOL &&
          !PREPARE_TOOLS.includes(c.capability) &&
          // What the model asked of the working material (D176 item 5) is no read: its query is the model's alone.
          !MATERIAL_TOOLS.includes(c.capability) &&
          // Nor is a reminder or a note it wrote (D176 item 9): what it did is the answer's acts.
          !OWN_DATA_TOOLS.includes(c.capability) &&
          c.capability !== turn.started?.capability,
      );
      const begun: Awaited<ReturnType<typeof startedDraft>> = turn.started
        ? await startedDraft(persona, turn.started, now.toISOString(), history)
        : {};
      // The sources are the systems the turn read and that answered, by the registry's names for them; a lookup of a
      // person is Clew's own (D115) and names none. A turn that read nothing names none: the answer is the assistant's.
      const answered: ReadRecord[] = answer.reads.length
        ? answer.reads.filter(r => !r.failed)
        : reads.filter(c => !(isRecord(c.output) && 'error' in c.output));
      // The record that stands open, read for the model (D136 item 6), is one of the systems the turn read, and so is
      // the system of a tool whose start it prepared, whose form it read.
      const sourced = [
        ...(standing.record ? [standing.record.source] : []),
        ...answered
          .filter(c => c.capability !== PERSON_TOOL)
          .map(c => tools.find(t => t.name === c.capability)?.source ?? CLEW_SOURCE),
        ...(starts.last ? [starts.last.source] : []),
      ];
      const source = sourced.length ? [...new Set(sourced)].join(', ') : 'Assistenten';
      const searched = answered.find(c => c.capability === SEARCH_TOOL && isSearchResult(c.output));
      // A source and a time the model wrote at the end anyway are cut: they stand under the answer, from the turn.
      const parsed = parseAnswer(answer.body, [...registry.list().map(c => c.source), CLEW_SOURCE, 'Assistenten']);
      const sources = searched ? citationsOf(searched.output as SearchResult) : undefined;
      // A document answer's view is its sources, named so; follow-ups come from the model's trailer, else the document's headings, else the nearest capabilities.
      // A chart the model drew of the working material (D176 item 5) is the answer's view: the last one stands.
      const chart = material?.chart();
      const view =
        chart ??
        (answer.view && answer.view.capability === SEARCH_TOOL ? { ...answer.view, title: 'Källor' } : answer.view);
      // The card draws the rows of its read that the answer is about (`cardRows`), worked out from the output as the
      // registry answered it and the answer as the person reads it.
      const declaredView = view?.declared ? tools.find(t => t.name === view.capability)?.view : undefined;
      const namedRows =
        view && declaredView ? cardRows(declaredView, view.input, answer.viewOutput, parsed.body) : undefined;
      // The read the person pointed at with a chip is what the turn is about (the product owner, 2026-11-16): its card
      // is drawn with the read's first rows whatever the answer's wording, since which rows a sentence happens to name
      // or count is the model's phrasing and not the person's question. And when the model answered without reading
      // anything that has a card, as it may from what an earlier turn said, the pointed read is made here, as the
      // person, so the card under the answer is still the thing they asked about, as it is now.
      const pointedTool = chips.objects
        .flatMap(o => (o.kind === 'capability' ? [tools.find(t => t.name === o.name)] : []))
        .find(t => t?.view && (t.view.kind === 'list' || t.view.kind === 'table'));
      let card = view;
      let shownRows = namedRows;
      // The work items the answer names among its read's rows (`namedItems`), so the pane beside the conversation can
      // lead to each of them: of the read the answer rests on, or of the pointed read made for the card below.
      let items = view && declaredView ? namedItems(declaredView, answer.viewOutput, parsed.body) : [];
      if (pointedTool?.view && view?.capability === pointedTool.name) {
        // An answer that names some of the rows (the late ones, the invoices) keeps the card on those rows.
        if (namedRows?.show === 'none') shownRows = { count: namedRows.count, show: 'all' };
      } else if (
        pointedTool?.view &&
        !view &&
        // The record that stands open is drawn from the read made for the model, with the page's input; when that read
        // was not made it is not made again here without it.
        (!(thing?.kind === 'record' && thing.capability === pointedTool.name) ||
          standing.record?.capability === pointedTool.name)
      ) {
        // Only the read the person pointed at is made for a card. A follow-up without a chip that the model answers
        // from what was said is not read again here: such a turn makes no read (a logged read least of all).
        try {
          const made = standing.record?.capability === pointedTool.name ? standing.record : undefined;
          const input = made?.input ?? {};
          const output = made ? made.output : await turn.run(pointedTool.name, {});
          const rows = cardRows(pointedTool.view, input, output, parsed.body);
          if (rows) {
            items = namedItems(pointedTool.view, output, parsed.body);
            card = {
              capability: pointedTool.name,
              input,
              title: pointedTool.title,
              source: pointedTool.source,
              declared: true,
            };
            shownRows = rows.show === 'none' ? { count: rows.count, show: 'all' } : rows;
          }
        } catch {
          // A read that takes an input, or a source that does not answer: the answer stands without a card.
        }
      }
      // Under another assistant's answer that Clew added nothing to, Clew offers nothing of its own (D125 item 6).
      const followUps = parsed.followUps.length
        ? parsed.followUps
        : !parsed.body && turn.consulted.length
          ? []
          : searched
            ? headingFollowUps((searched.output as SearchResult).rows)
            : nearest(text, tools).map(t => t.title);
      const draft = drafts.last;
      // A draft of an action about the record that stood open (D137 item 4): that record, as the page named it.
      const recordAction = draft && openRecord ? recordActions.find(a => a.id === draft.actionId)?.record : undefined;
      // Open work about a person the model looked up is drawn only when the answer speaks of it.
      const found = [...lookedUp.values()].flatMap(p =>
        told
          .work(p)
          .filter(t => speaksOf(parsed.body, t.title))
          .map(t => t.id),
      );
      const shape: Produced['shape'] =
        draft || prepared.last || starts.last || turn.started ? 'forslag' : (parsed.shape ?? (view ? 'vy' : 'svar'));
      // What the answer was written from besides this turn's reads (`MessageMeta.basis`): the work items whose own text
      // the prompt carried (a guarded item's title and buttons are not its text), the systems of everything the person
      // pointed at, of the work about the people the turn named or looked up and of the rows its reads answered (a
      // composite's hits and rows, the person's work items), and what the earlier answers it heard were written from.
      const pointedAt = chips.objects.filter(objectOpen);
      const kept = material?.about() ?? { about: [], more: false };
      const basis = basisOf(
        // What this turn pointed at comes last: the list keeps its newest hundred.
        [
          ...inherited.items,
          ...pointedAt.flatMap(o => ('thread' in o && !people.guards(o.thread) ? [o.thread.id] : [])),
        ],
        [
          ...pointedAt.map(o => originOf(o).connector),
          ...[...namedWork(told), ...[...lookedUp.values()].flatMap(p => told.work(p))].map(t => t.connector),
          ...answered.flatMap(r => rowConnectors(registry.find(r.capability)?.capability.view, r.output)),
          // The systems whose tool forms the model was given (`clew.prepare`).
          ...formsRead,
          // The workbench, when the model computed on the working material (D176 item 5).
          ...(holder && material?.asked() ? [holder.connector] : []),
          ...inherited.connectors,
        ],
        [...inherited.capabilities, ...(standing.record ? [standing.record.capability] : [])],
      );
      return {
        body: parsed.body,
        source,
        shape,
        assistant: 'model',
        clewActions: [],
        toolCalls: reads,
        followUps,
        ...(card ? { view: card } : {}),
        ...(shownRows ? { viewRows: shownRows } : {}),
        ...(items.length ? { viewItems: items } : {}),
        ...(sources?.length ? { sources } : {}),
        ...(draft && recordAction && openRecord
          ? {
              recordDraft: {
                capability: recordAction.capability,
                record: { capability: openRecord.capability, input: openRecord.input },
                values: draft.values,
                action: recordAction,
              },
              ...begun,
            }
          : draft && subject
            ? {
                draft: {
                  kind: 'action' as const,
                  threadId: subject.id,
                  actionId: draft.actionId,
                  values: draft.values,
                  thread: subject,
                },
              }
            : begun),
        ...(prepared.last ? { prepared: prepared.last } : {}),
        ...(starts.last ? { toolStart: starts.last } : {}),
        model: { id: model.id, title: model.title },
        ...(found.length ? { cards: found } : {}),
        basis,
        // D150: whom the answers that kept the tables it computed on were about, too.
        ...(inherited.about.length || begun.about?.length || kept.about.length
          ? { about: [...(begun.about ?? []), ...inherited.about, ...kept.about] }
          : {}),
        ...(inherited.aboutMore || begun.aboutMore || kept.more ? { aboutMore: true as const } : {}),
        ...(chart && card === chart ? { chart: true as const } : {}),
      };
    } catch (e) {
      if (!turn.called) called(e instanceof ModelUnavailable ? e.usage : undefined);
      if (turn.signal?.aborted) throw new TurnStopped();
      // The model chose an assistant and then wrote nothing, or ran out of time: its choice stands, since its text was
      // never going to be the answer.
      if (handTo.assistant) {
        if (sent) turn.emit({ type: 'text', delta: '', reset: true });
        return { handTo: handTo.assistant.id };
      }
      // Only an endpoint that did not answer, or refused the key, is down (`ModelHealth`).
      const wire = [e, e instanceof Error ? e.cause : undefined].find((c): c is WireError => c instanceof WireError);
      if (wire && wire.kind !== 'unsupported') models.health.mark(model.providerId, false, clock().toISOString());
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      deps.log('assistant: model unavailable, falling back to the router:', reason);
      if (sent) turn.emit({ type: 'text', delta: '', reset: true });
      return { unavailable: reason };
    } finally {
      time?.end();
    }
  }
  /**
   * One turn of the conversation. A listener hears its steps and the model's text while it runs (D36); the turn, its two
   * messages and its audit row are still written together once the answer is known, and a turn stopped before that
   * writes nothing of the conversation. A turn stopped after a propose had become a work item is written whole, with
   * the item as its answer (WD-L3): the item was committed with its own audit row when it started, and the
   * conversation says so. A turn that ends without an answer after it called a model, read anything or started a work
   * item (stopped, offered to another system's assistant, or failed on the way) still writes its audit row (`unanswered`): which
   * model was sent what is never lost (D91, D122 item 8). A question sent with a key (`ConversationInput.turn`) that is
   * already written is answered with that turn and asks nothing, when it is the same request; a key that is another
   * question's is refused before anything is asked (`written`). `opts` is the server's own (`ConverseOptions`): a
   * standing task's turn is asked by the server for the person, with the task's text as the question.
   */
  async function converse(
    persona: AuthenticatedContext,
    input: ConversationInput,
    observer: TurnObserver = {},
    opts: ConverseOptions = {},
  ): Promise<ConversationResponse> {
    // The same question sent again under its key (WD-L3), after a stop or an answer that broke on its way: the turn as
    // it was written, and nothing asked or written again. A key that is another question's is refused here.
    if (!input.turn) return keyedTurn(persona, input, observer, opts);
    const done = await written(persona, input.turn, input);
    if (done) return done;
    const key = runningKey(persona, input.turn);
    const identity = turnRequestKey(input);
    const active = running.get(key);
    if (active) {
      if (active.identity !== identity) throw new InputError(KEY_REFUSED);
      await active.turn;
      const answer = await written(persona, input.turn, input);
      if (!answer) throw new InputError(KEY_REFUSED);
      return answer;
    }
    const turn = keyedTurn(persona, input, observer, opts);
    running.set(key, { identity, turn });
    try {
      return await turn;
    } finally {
      running.delete(key);
    }
  }
  /** The turns running in this process, by the person and the question's key (WD-L3). */
  const running = new Map<string, { identity: string; turn: Promise<ConversationResponse> }>();
  const runningKey = (persona: AuthenticatedContext, key: string) => `${persona.id}\n${key}`;
  async function keyedTurn(
    persona: AuthenticatedContext,
    input: ConversationInput,
    observer: TurnObserver,
    opts: ConverseOptions = {},
  ): Promise<ConversationResponse> {
    try {
      // Handed to an assistant of another system: the person's words go there unchanged and Clew's own model is not
      // asked. Its answer stands as its own; Clew never answers in its place unasked. A standing task is Clew's own
      // assistant's to carry out, and is never handed over.
      return await (input.assistant && !opts.standing
        ? handOver(persona, input, observer)
        : clewTurn(persona, input, observer, opts));
    } catch (e) {
      // Two sends of one question raced and the other wrote first (the key is written once): its turn is the answer.
      // Each turn that lost wrote its own record of what it asked (`conversation.failed`).
      const expected =
        e instanceof TurnStopped ||
        e instanceof HandoverOffered ||
        e instanceof HandoverHeld ||
        e instanceof InputError;
      if (!input.turn || expected) throw e;
      let done: ConversationResponse | undefined;
      try {
        done = await written(persona, input.turn, input);
      } catch (refused) {
        // The key that won was another question's: that is the answer, as it is before anything is asked.
        if (refused instanceof InputError) throw refused;
      }
      if (done) return done;
      throw e;
    }
  }
  /**
   * The turn a question sent with this key was written as (WD-L3), answered as a turn is: the conversation as it stands
   * and the answer that followed the question. Undefined when no question carries the key. A key is written once in
   * the installation, so it is looked up across it: with the `request` it was sent again with, one that is another
   * person's, or this person's for another conversation, other words or another assistant, is refused (`InputError`,
   * in words that say nothing of where the key is held), and so is one in a conversation the person may no longer see.
   * Without a request (the page's read-back) it is undefined unless it is the person's own and theirs to see. What an
   * answer offered for the moment (Clew's actions, the verbs) is not offered again; the draft is drawn again only while
   * its item can be read.
   */
  async function written(
    persona: AuthenticatedContext,
    key: string,
    request?: ConversationInput,
  ): Promise<ConversationResponse | undefined> {
    const held = await store.turnWritten(key);
    if (!held) return undefined;
    const conversation = held.personId === persona.id ? await access.read(persona, held.threadId) : undefined;
    const asked = conversation ? conversation.messages.findIndex(m => m.role === 'user' && m.meta?.turn === key) : -1;
    if (request && !(await matchesWrittenTurn(conversation, asked, request))) throw new InputError(KEY_REFUSED);
    if (!conversation) return undefined;
    const answer = asked < 0 ? undefined : conversation.messages.slice(asked + 1).find(m => m.role === 'assistant');
    if (!answer) return undefined;
    const meta = answer.meta ?? {};
    const drafted = meta.draft ? await access.read(persona, meta.draft.threadId) : undefined;
    return {
      conversationId: conversation.id,
      thread: conversation,
      shape: meta.shape ?? 'svar',
      assistant: meta.assistant ?? 'router',
      answer: { body: answer.body, source: meta.source ?? '', at: answer.createdAt },
      ...(meta.view ? { view: meta.view } : {}),
      ...(meta.draft && drafted ? { draft: { ...meta.draft, thread: drafted } } : {}),
      clewActions: [],
      followUps: meta.followUps ?? [],
      ...(meta.sources?.length ? { sources: meta.sources } : {}),
      ...(meta.model ? { model: meta.model } : {}),
    };
  }
  /**
   * What a question sent with a turn key came to (WD-L3): the page reads it after a stop or a broken answer. A read. A
   * turn with that key still running in this process is waited for, `TURN_WAIT_MS` at most, so a turn stopped after its
   * propose became a work item is read once it is written, not before. Behind several server processes the read may
   * reach another than the one running the turn; then the key keeps the question safe: sent again, it is answered with
   * what was written, never asked twice.
   */
  async function writtenTurn(persona: AuthenticatedContext, key: string): Promise<WrittenTurn> {
    if (!TURN_KEY.test(key)) throw new InputError('Ogiltig förfrågan.');
    const run = running.get(runningKey(persona, key));
    if (run) await settledWithin(run.turn, TURN_WAIT_MS);
    return { written: (await written(persona, key)) ?? null };
  }
  /** One turn to Clew's own assistant, and its record when it ends without an answer. */
  async function clewTurn(
    persona: AuthenticatedContext,
    input: ConversationInput,
    observer: TurnObserver,
    opts: ConverseOptions = {},
  ): Promise<ConversationResponse> {
    const turn = turnFor(persona, observer, opts);
    try {
      return await answerTurn(persona, input, observer, turn);
    } catch (e) {
      // No conversation is written: a title still being asked for is not waited for.
      turn.title?.stop();
      try {
        await unanswered(persona, input, turn, e);
      } catch (failure) {
        // The turn's own error is what the person is told; a record that could not be written is logged beside it.
        deps.log(
          'assistant: the audit row of a turn without an answer was not written:',
          String(failure).slice(0, 200),
        );
      }
      throw e;
    }
  }
  /**
   * The audit row of a turn that ends without an answer: `conversation.stopped` when the person pressed Stoppa before a
   * propose became a work item, `conversation.offered` when the model suggested another system's assistant and the
   * person is asked first, and `conversation.failed` when anything else ended it (a read the router made that failed, a
   * store that did not answer, a turn whose key another send wrote first), with the error's kind (`failure`, its class
   * name) and never its message, which may hold the source's words or a statement's values. It says which model the
   * turn was sent to and what the call cost, every read the turn made with its count, the work item a propose became
   * and the assistant offered; never a word of the question or of what was read. A turn that did none of that writes
   * nothing. The subject is the conversation, or the person when the turn was to start one. A turn stopped after its
   * propose became a work item, or whose model suggested another assistant after that, does not end here: it is
   * written whole, the item its answer, and a stop says `stopped: true` in its `conversation.asked` or
   * `conversation.replied` row (WD-L3). A failure is its own action and not a stop with a reason, so the stops the
   * people pressed are the `conversation.stopped` rows and the turn rows with `stopped: true`, and nothing else.
   */
  async function unanswered(persona: AuthenticatedContext, input: ConversationInput, turn: Turn, ended: unknown) {
    if (
      !turn.called &&
      !turn.title &&
      !turn.reads.length &&
      !turn.started &&
      !turn.consulted.length &&
      !turn.acts.list.length
    )
      return;
    // The title call went to the model with the question too (D91): what it cost, once it has ended.
    const titleCall = turn.title ? (await turn.title.done).call : undefined;
    const action =
      ended instanceof TurnStopped
        ? 'conversation.stopped'
        : ended instanceof HandoverOffered
          ? 'conversation.offered'
          : 'conversation.failed';
    // A turn that wrote in the person's own data stored its new conversation first (`Turn.conversation`): that is the
    // row's subject then, as the writes' own rows name it.
    const own = turn.own?.audit();
    const stored = !input.conversationId && own && turn.conversation ? turn.conversation.id() : undefined;
    await store.transaction(tx =>
      tx.writeAudit({
        actor: persona.principal.id,
        action,
        subject: input.conversationId
          ? 'thread:' + input.conversationId
          : stored
            ? 'thread:' + stored
            : 'person:' + persona.id,
        at: clock().toISOString(),
        details: {
          // The standing task the turn carried out (D176 item 9), by its id; never its text.
          ...(turn.standing ? { standing: { task: turn.standing.task } } : {}),
          ...(own ? { own } : {}),
          ...(turn.alone ? { alone: turn.alone } : {}),
          chips: (input.chips ?? []).map(c => c.ref),
          ...(turn.reads.length ? { reads: turn.reads } : {}),
          ...(turn.started ? { started: { thread: turn.started.threadId, capability: turn.started.capability } } : {}),
          ...(turn.called ? { model: turn.called.model.id, modelCall: turn.called.call } : {}),
          ...(titleCall ? { titleCall } : {}),
          ...(ended instanceof HandoverOffered ? { offered: ended.assistant.id } : {}),
          // What went to other systems' assistants before the turn ended (D177 item 9): the question left Clew though
          // no conversation is written, and is on record as each consult's row would have it.
          ...(turn.consulted.length ? { consulted: turn.consulted.map(consultAudit) } : {}),
          ...(turn.assistantHeld ? { assistantHeld: turn.assistantHeld } : {}),
          ...(turn.material?.audit() ? { material: turn.material.audit() } : {}),
          ...(action === 'conversation.failed'
            ? { failure: (ended instanceof Error ? ended.name : typeof ended).slice(0, 40) }
            : {}),
        },
      }),
    );
  }
  async function answerTurn(
    persona: AuthenticatedContext,
    input: ConversationInput,
    observer: TurnObserver,
    turn: Turn,
  ): Promise<ConversationResponse> {
    const chips: Chip[] = input.chips ?? [];
    const resolved = await resolveChips(deps, persona, chips, input.beside);
    const existing = input.conversationId ? await access.read(persona, input.conversationId) : undefined;
    if (input.conversationId && (!existing || existing.kind !== 'question'))
      throw new InputError('Samtalet finns inte.');
    const history = existing?.messages ?? [];
    turn.history = history;
    // The thing that stands open (D136 item 1): what the page says now, else what the conversation kept from the page it
    // was asked beside, so every later turn is about it wherever it is continued. Resolved again below, as the asker.
    const asked = pageThing(input.thing);
    const thing = asked ?? existing?.askedBeside?.thing;
    // Only a conversation this question starts is kept as asked beside the page; on one that exists `page` says nothing
    // (D141). It keeps the thing the page showed (D136 item 1): which thing, never what the browser said about it.
    const beside: AskedBeside | undefined =
      !existing && input.page
        ? { subject: input.page.subject, label: input.page.label, openedAt: null, ...(asked ? { thing: asked } : {}) }
        : undefined;
    // Why the conversation is there: the person asked, or a standing task they gave the assistant was carried out, which
    // the trigger also says by itself, so Alla samtal can tell the two apart (`standing`).
    const startedBy = (source: string, at: string): Thread['trigger'] => ({
      reason: turn.standing ? 'Du bad Fråga AI göra det här' : 'Du ställde en fråga',
      source,
      at,
      ...(turn.standing ? { standing: true as const } : {}),
    });
    /**
     * A conversation this question starts, as it is stored: by the turn's write, or before a write that names it. Its
     * title is the one the model wrote for it (`title.ts`), else the question, clipped.
     */
    const startedConversation = (
      id: string,
      at: string,
      summary: string,
      source: string,
      handover?: Handover,
      title?: string,
    ) => ({
      id,
      personId: persona.id,
      kind: 'question' as const,
      topic: 'question',
      title: title ?? clippedTitle(input.text),
      state: 'open' as const,
      week: null,
      connector: 'clew',
      area: 'fragor',
      summary,
      // Asked in the pane beside a page (D141 rule 6): the conversation keeps the page's subject, so the pane finds
      // it again on any device, and stays out of the rail's latest until it is opened as a conversation.
      ...(beside ? { askedBeside: beside } : {}),
      ...(handover ? { handover } : {}),
      items: [],
      actions: [],
      waitingOn: null,
      deadline: null,
      trigger: startedBy(source, at),
      createdAt: at,
      updatedAt: at,
    });
    // The conversation the turn is written in (D176 item 9): the one it continues, or a new one whose id is given once.
    // A write in the person's own data names it, and a new one is stored before the first such write, so no write ever
    // names a conversation that is not there; the turn's own write then completes it. A turn that writes nothing of
    // the kind stores the conversation once, at its end, as always.
    let fresh: string | undefined;
    let storing: Promise<string> | undefined;
    let storedEarly = false;
    const writtenIn: NonNullable<Turn['conversation']> = {
      id: () => existing?.id ?? (fresh ??= ids()),
      stored: () => {
        if (existing) return Promise.resolve(existing.id);
        storing ??= (async () => {
          const id = writtenIn.id();
          const at = clock().toISOString();
          await store.transaction(async tx => {
            if (!(await tx.insertThread(startedConversation(id, at, '', 'Assistenten'))))
              throw new Error('The conversation could not be stored before a write that names it.');
            // The row has its audit row in its own transaction, as every write does; the turn's own row follows it.
            await tx.writeAudit({
              actor: persona.principal.id,
              action: 'conversation.begun',
              subject: 'thread:' + id,
              at,
              details: { for: 'own' },
            });
          });
          storedEarly = true;
          return id;
        })();
        return storing;
      },
    };
    turn.conversation = writtenIn;
    // The people the question names among those the asker manages, and the asker's open work about them (D115); a
    // person whose page stands open is one of them when the asker manages them (D136 item 2).
    const people = await peopleInTurn(
      deps,
      persona,
      input.text,
      history.filter(m => m.role === 'user').map(m => m.body),
      thing?.kind === 'person' ? thing.id : undefined,
    );
    // The cards this turn is about (H1): the chipped cards, else the open cards the question names. Asking for a card and
    // being told about it land on the same card. A card the conversation already shows is not drawn again: that one is live.
    // The item a standing task left is the assistant's own answer under what the person asked it to do, no case from a
    // system: words it shares with a question never name it (D176 item 9).
    const chippedCards = [...resolved.threads.values()].filter(t => t.kind === 'pushed');
    // A question that names one of the asker's people and shares words with their work names that work and no other
    // card (product owner, 2026-12-12): "Godkänn Johans" is Johan's request, not every card that begins "Godkänn".
    const openCards = chippedCards.length
      ? []
      : (await access.list(persona, clock().toISOString())).filter(
          t => t.state === 'open' && t.kind === 'pushed' && !isStandingItem(t),
        );
    const theirs = new Set(namedWork(people).map(t => t.id));
    const aboutThem = theirs.size
      ? matchCards(
          input.text,
          openCards.filter(t => theirs.has(t.id)),
        )
      : [];
    const named = aboutThem.length ? aboutThem : matchCards(input.text, openCards);
    // D150: every item the turn is given, as it stands now. Whole: what the person pointed at and the cards the
    // question named. By its title: the asker's work about the people it named or whose page stands open.
    turn.items.push(...resolved.threads.values(), ...named);
    turn.titled.push(...namedWork(people), ...(people.open ? people.work(people.open) : []));
    const shown = new Set(history.flatMap(m => m.meta?.cards ?? []));
    // The model reads a named card as if the person had pointed at it, when it may have the card's system (D122 item 4):
    // the person named it in words and did not point, so one it may not have is left out, not said to be there.
    const told = named.filter(t => registry.forModel(t.connector));
    const context: ResolvedChips = told.length
      ? {
          ...resolved,
          objects: [
            ...resolved.objects,
            ...told.map(t => ({ kind: 'thread' as const, ref: 'thread:' + t.id, thread: t })),
          ],
        }
      : resolved;
    let produced: Produced | undefined;
    if (resolved.primaryThread) produced = await chipPath(persona, input.text, resolved.primaryThread);
    // The person's model is resolved on the server for every turn (D24): their pick, else the default; none means the router (D8).
    const model = produced ? undefined : await models.resolve(persona);
    // The conversation a person's question starts gets its title from the model (`title.ts`), asked now from the question
    // alone, beside the turn's own call, and waited for at its end. Never for a standing task's turn, whose question is
    // the person's earlier instruction, nor for a turn that continues a conversation, whose title stays as it is.
    if (!existing && model && !turn.standing && deps.titles)
      turn.title = askTitle({
        generate: model.generate,
        providerId: model.providerId,
        question: input.text,
        clock,
        ...(turn.signal ? { signal: turn.signal } : {}),
        // Which kind of failure, never its words (D91): they may hold the question.
        failed: e =>
          deps.log('assistant: a conversation’s title was not written:', e instanceof Error ? e.name : typeof e),
      });
    const fallback = model ? 'unavailable' : 'router';
    let fallbackReason: string | undefined;
    // The model suggested another system's assistant after its propose had become a work item.
    let handedOn = false;
    if (!produced && model) {
      // The assistants the model may consult, or hand this question to on the person's yes (D125 item 11, D177 item 9):
      // only a question with nothing attached and nothing standing open on the page, since nothing of the conversation
      // may follow it. A conversation may have an exchange with more than one of them. A source that does not answer in
      // time offers none, and Clew answers. A question that names someone the person manages or one of their open
      // cards is held by the tool itself (D125 item 13): nothing is sent or offered, and the model answers.
      // Where the person cannot be asked (a caller that offers nothing, Hem's line and the pane beside a page, a person
      // who said no to an offer), only the assistants of a connection consulted without asking remain (D177 item 9):
      // the administrator's switch is what lets them be asked there, and no source is asked for its list without one.
      const unasked = (a: HandoverAssistant) => registry.consultsUnasked(a.id.slice(0, a.id.indexOf(':')));
      const asksFirst = !!observer.offers && !input.own;
      const outside =
        model.tools &&
        !chips.length &&
        !thing &&
        (asksFirst || registry.list().some(c => registry.consultsUnasked(c.id)))
          ? deps.handover
          : undefined;
      const listed = outside ? await outside.list(persona).catch(() => []) : [];
      const routable = (asksFirst ? listed : listed.filter(unasked)).slice(0, ROUTABLE_MAX);
      // What D125 item 13 holds, by the check the hand-over makes: a name among the person's people, or an open card.
      const held: HeldFor | undefined = people.named.length ? 'person' : named.length ? 'card' : undefined;
      let outcome: Awaited<ReturnType<typeof modelPath>> | undefined;
      try {
        outcome = await modelPath(
          persona,
          input.text,
          history,
          context,
          model,
          turn,
          people,
          thing,
          routable,
          {
            ...(held ? { held } : {}),
            kept: existing?.handover ?? null,
            ...(input.turn ? { key: input.turn } : {}),
          },
          input.material,
        );
      } catch (e) {
        // Stopped after its propose had become a work item (WD-L3), or after it carried something out alone (D176 item
        // 8): the turn is written with that as its answer below, so the conversation never leaves an item or an act
        // unsaid. Stopped before that, nothing is written.
        if (!(e instanceof TurnStopped && (turn.started || turn.acts.list.length))) throw e;
      }
      // The model suggests an assistant of another system: the person is asked before anything leaves Clew, and the
      // turn ends here with no conversation saved, as a stopped one does; its audit row is `unanswered`'s. Once its
      // propose has become a work item, or it carried something out alone, it is not offered: that is the turn's
      // answer, written whole as a stopped turn's is, so no item or act is ever left without the turn that did it.
      if (outcome && 'handTo' in outcome && !turn.started && !turn.acts.list.length) {
        const suggested = routable.find(a => a.id === outcome.handTo);
        if (suggested) throw new HandoverOffered(suggested);
      }
      if (outcome && 'handTo' in outcome) {
        handedOn = !!turn.started || turn.acts.list.length > 0;
        fallbackReason = turn.started
          ? 'suggested an assistant after starting a work item'
          : turn.acts.list.length
            ? 'suggested an assistant after acting alone'
            : 'suggested an assistant that is not listed';
      } else if (outcome && 'unavailable' in outcome) fallbackReason = outcome.unavailable;
      else if (outcome) produced = outcome;
    }
    // A stop that came after a propose had become a work item, or after the assistant carried something out alone,
    // stops nothing more: the item and the acts stay, and the turn is written with them as the answer, so what the turn
    // wrote is always whole (WD-L3).
    const stopped = !!observer.signal?.aborted && (!!turn.started || turn.acts.list.length > 0);
    // The model failed, was stopped or suggested another assistant after its propose had become a work item: the item
    // is the answer, and nothing is routed or started a second time. A stopped or handed-on turn's answer is Clew's own
    // words, not those of a model that failed.
    if (!produced && turn.started)
      produced = await startedAnswer(persona, turn.started, stopped || handedOn ? 'router' : fallback, history, turn);
    // The same after the assistant carried something out alone (D176 item 9): what it did is the answer.
    if (!produced && turn.acts.list.length) produced = actsAnswer(turn, stopped || handedOn ? 'router' : fallback);
    // The model failed after another system's assistant had answered (D177 item 9): that answer stands with the person,
    // and Clew adds nothing of its own beneath it, the router's guess least of all.
    if (!produced && turn.consulted.some(c => !c.failed))
      produced = {
        body: '',
        source: 'Assistenten',
        shape: 'svar',
        assistant: fallback,
        clewActions: [],
        followUps: [],
      };
    if (!produced && named.length) produced = cardPath(named, fallback);
    if (!produced) produced = await routerPath(persona, input.text, fallback, turn, people);
    if (observer.signal?.aborted && !turn.started && !turn.acts.list.length) throw new TurnStopped();
    // Drawn in the turn: the chipped or named cards, then the asker's work about the people the question names or the
    // model looked up (D115), each once, three at most. Under a model's answer, work about a named person is drawn
    // only when the answer speaks of it: the model is told of that work and points at it when the question is about
    // it. Without a model nothing can tell, so it is kept and drawn as quiet rows (`cardsAs`).
    const byModel = produced.assistant === 'model';
    const answered = produced.body;
    // An answer that fills in an action of one item, or starts one, is about that item: a card that only shares words
    // with the question is not drawn beside it, where it read as the item the draft was for.
    const own = produced.draft?.kind === 'action' ? produced.draft.threadId : turn.started?.threadId;
    const pointed = [...chippedCards, ...named.filter(t => !own || t.id === own)].map(t => t.id);
    // The work about the person whose page stands open (D136 item 2) is drawn as a looked-up person's is: under a
    // model's answer that speaks of it. Without a model nothing can tell, and the page shows it already.
    const about = [
      ...namedWork(people).filter(t => !byModel || speaksOf(answered, t.title)),
      ...(byModel && people.open ? people.work(people.open).filter(t => speaksOf(answered, t.title)) : []),
    ].map(t => t.id);
    const cards = [...new Set([...pointed, ...about, ...(produced.cards ?? [])])]
      .filter(id => !shown.has(id))
      .slice(0, 3);
    // A work item this turn started is drawn in the turn, also under a draft of its action: the draft's buttons open
    // the action's own dialog, and that dialog is the item's.
    if (turn.started && !cards.includes(turn.started.threadId)) cards.unshift(turn.started.threadId);
    const asRows =
      !byModel && cards.length > 0 && !cards.some(id => pointed.includes(id) || id === turn.started?.threadId);
    const at = clock().toISOString();
    // The id the turn's writes in the person's own data named, when they did (`turn.conversation`).
    const conversationId = writtenIn.id();
    const refs = chips.map(c => c.ref);
    // D150: whom the items of the turn are about: those it was given, and those it drafted on or started.
    const fromItems = await aboutItems(
      persona,
      // The item an action was drafted on is the copy the draft was made from.
      [...turn.items, ...(produced.draft?.thread ? [produced.draft.thread] : [])],
      turn.titled,
      [
        ...(produced.draft ? [produced.draft.threadId] : []),
        ...(produced.forslag ? [produced.forslag.threadId] : []),
        ...(turn.started ? [turn.started.threadId] : []),
      ],
    );
    // What other systems' assistants answered in the turn (D177 item 9), in the order asked, is kept with the answer and
    // is part of what it was written from: their connectors and the listing reads they were asked through, so the
    // conversation's history withholds the turn from Clew's model once one of them is closed to the assistant (D122
    // item 4). The conversation remembers each exchange (D128 item 6), so a follow-up continues the source's
    // conversation and the panel beside the conversation continues it too.
    const consulted = turn.consulted.map(c => c.answer);
    const consultedConnectors = turn.consulted.map(c => c.connector);
    const consultedReads = turn.consulted.flatMap(c => {
      const list = registry.connector(c.connector)?.assistants?.list;
      return list ? [list] : [];
    });
    const basis = turn.consulted.length
      ? basisOf(
          produced.basis?.items ?? [],
          [...(produced.basis?.connectors ?? []), ...consultedConnectors],
          [...(produced.basis?.capabilities ?? []), ...consultedReads],
        )
      : produced.basis;
    const exchanges = turn.consulted.reduce<Handover | undefined>(
      (state, c) =>
        withHandover(state, {
          assistant: c.answer.assistant,
          name: c.answer.name,
          source: c.answer.source,
          ...(c.session ? { session: c.session } : {}),
          ...(c.answer.link ? { link: c.answer.link } : {}),
        }),
      existing?.handover ?? undefined,
    );
    const handover = turn.consulted.length ? exchanges : undefined;
    // A conversation whose answer is another assistant's alone is summed up by that answer.
    const summary = produced.body || consulted.find(c => !c.failed)?.body || produced.body;
    // What the question brought to the working material and what the turn kept (D176 item 5), whatever path answered.
    const broughtMaterial = turn.material?.brought();
    const keptMaterial = turn.material?.kept();
    const materialSteps = turn.material?.steps() ?? [];
    const materialAudit = turn.material?.audit();
    // The title the model wrote for the conversation, bounded by `TITLE_MS` and normally written long before the
    // answer. A turn written whole after the person pressed Stoppa keeps the question, clipped, as its title.
    const titled = turn.title ? await turn.title.done : undefined;
    const title = stopped ? undefined : titled?.title;
    const assistantMeta: MessageMeta = {
      shape: produced.shape,
      assistant: produced.assistant,
      source: produced.source,
      // Include the full available source set: nested search and generated prose can combine several sources.
      // A consulted answer stays readable only while the person still has its connector and listing, as a hand-over's.
      access: {
        connectors: [
          ...new Set([
            ...registry
              .list()
              .filter(c => registry.visible(persona, c.id))
              .map(c => c.id),
            ...consultedConnectors,
          ]),
        ],
        capabilities: [
          ...new Set([
            ...registry.capabilitiesFor(persona).map(c => c.capability.name),
            ...consultedReads,
            // A chart of the working material (D176 item 5) is read again by its read, which no list of the person's
            // capabilities names: the answer stays readable while that read is theirs.
            ...(produced.chart && produced.view ? [produced.view.capability] : []),
          ]),
        ],
        authorizationVersion: persona.authorizationVersion,
        // D150: whom the answer is about, from the reads of the turn, the answers it heard, the people the turn
        // brought in and the work items it was written from, drafted on or started.
        ...aboutOf(
          [
            ...turn.about,
            ...(turn.heard?.about ?? []),
            ...(produced.about ?? []),
            ...people.named
              .flatMap(n => (n.found.match === 'one' ? [n.found.person] : n.found.people))
              .map(aboutManaged),
            ...(people.open ? [aboutManaged(people.open)] : []),
            ...fromItems.about,
          ],
          !!produced.aboutMore || !!turn.heard?.more || fromItems.more,
        ),
      },
      ...(produced.view ? { view: produced.view } : {}),
      ...(produced.viewRows ? { viewRows: produced.viewRows } : {}),
      ...(produced.viewItems?.length ? { viewItems: produced.viewItems } : {}),
      ...(produced.draft
        ? {
            draft: {
              kind: produced.draft.kind,
              threadId: produced.draft.threadId,
              ...(produced.draft.refs ? { refs: produced.draft.refs } : {}),
              ...(produced.draft.week ? { week: produced.draft.week } : {}),
              ...(produced.draft.actionId ? { actionId: produced.draft.actionId } : {}),
              ...(produced.draft.values ? { values: produced.draft.values } : {}),
              ...(produced.draft.fromSource ? { fromSource: produced.draft.fromSource } : {}),
            },
          }
        : {}),
      ...(produced.recordDraft
        ? {
            recordDraft: {
              capability: produced.recordDraft.capability,
              record: produced.recordDraft.record,
              values: produced.recordDraft.values,
            },
          }
        : {}),
      ...(produced.prepared ? { prepared: produced.prepared } : {}),
      // A tool start the answer prepared (D176 item 3, as the product owner changed it on 2026-12-11): the tool and what
      // the assistant filled in, so a person who returns to the conversation sees it and the card opens the form filled
      // in. Kept here and nowhere else: never in the audit row, a log line or an address.
      ...(produced.toolStart ? { toolStart: produced.toolStart } : {}),
      ...(produced.toolCalls?.length
        ? { toolCalls: produced.toolCalls.map(c => ({ capability: c.capability, input: c.input })) }
        : {}),
      // What the turn read and how much, for the next turn's prompt; never a row (D122 item 8).
      ...(turn.reads.length ? { reads: turn.reads.slice(0, 20) } : {}),
      ...(produced.sources?.length ? { sources: produced.sources } : {}),
      ...(produced.followUps.length ? { followUps: produced.followUps.slice(0, 3) } : {}),
      ...(cards.length ? { cards } : {}),
      ...(asRows ? { cardsAs: 'rows' as const } : {}),
      ...(produced.model ? { model: produced.model } : {}),
      // What the model call cost (D91), also when the router answered in its place.
      ...(turn.called ? { modelCall: turn.called.call } : {}),
      // What the call that wrote the conversation's title cost, also when it failed; never the title.
      ...(titled ? { titleCall: titled.call } : {}),
      ...(fallbackReason ? { fallbackReason } : {}),
      ...(basis && Object.keys(basis).length ? { basis } : {}),
      ...(consulted.length ? { consulted } : {}),
      // The tables the turn kept from reads too long for the model, and what it did with the working material, for the
      // steps the answer shows (D176 item 5): items by their refs, never a query or a value.
      ...(keptMaterial ? { material: keptMaterial } : {}),
      ...(materialSteps.length ? { materialSteps } : {}),
      // What the assistant carried out alone in the turn (D176 items 8 and 9), so the conversation read later draws
      // each receipt: what stands now is read from the person's own data and the item, never from here.
      ...(turn.acts.list.length ? { acts: turn.acts.list.slice(0, ACTS_MAX) } : {}),
    };
    const pageHash = input.turn ? await turnPageHash(input) : null;
    const askedMeta: MessageMeta = {
      ...(pageHash ? { turnPageHash: pageHash } : {}),
      ...(chips.length ? { chips, refs } : {}),
      ...(input.turn ? { turn: input.turn, turnBeside: resolved.beside ?? null } : {}),
      // The files the person handed in with the question (D176 item 5), by their names and refs in the space.
      ...(broughtMaterial ? { material: broughtMaterial } : {}),
    };
    const ownAudit = turn.own?.audit();
    const itemDraft =
      produced.draft?.kind === 'action' && produced.draft.actionId && produced.draft.threadId !== conversationId
        ? { ...produced.draft, actionId: produced.draft.actionId }
        : undefined;
    await store.transaction(async tx => {
      if (!existing && !storedEarly)
        await tx.insertThread(startedConversation(conversationId, at, summary, produced!.source, handover, title));
      else
        await tx.updateThread(conversationId, {
          summary,
          updatedAt: at,
          ...(handover ? { handover } : {}),
          // A conversation stored before the turn's first write in the person's own data is completed here, with the
          // title the model wrote for it where it wrote one.
          ...(existing ? {} : { trigger: startedBy(produced!.source, at), ...(title ? { title } : {}) }),
        });
      await tx.addMessage(conversationId, {
        role: 'user',
        body: input.text,
        at,
        ...(Object.keys(askedMeta).length ? { meta: askedMeta } : {}),
      });
      await tx.addMessage(conversationId, { role: 'assistant', body: produced!.body, at, meta: assistantMeta });
      // An action the assistant filled in is the item's draft as well (product owner, 2026-12-12): the item is found
      // in Att göra without the conversation, and its form opens with the same answers. It is written as a selection's
      // draft is, a message of the item's with its own row; the row names the asks and never a value. Where the answer
      // is about somebody the message keeps that record, so it is withheld when the answer is (D150).
      if (itemDraft) await writeItemDraft(tx, persona, itemDraft, { conversationId, at, access: assistantMeta.access });
      // Each assistant of another system the turn consulted (D177 item 9): which one, never a word of either text.
      for (const c of turn.consulted)
        await tx.writeAudit({
          actor: persona.principal.id,
          action: 'conversation.consulted',
          subject: 'thread:' + conversationId,
          at,
          details: consultAudit(c),
        });
      await tx.writeAudit({
        actor: persona.principal.id,
        action: existing ? 'conversation.replied' : 'conversation.asked',
        subject: 'thread:' + conversationId,
        at,
        details: {
          assistant: produced!.assistant,
          shape: produced!.shape,
          chips: refs,
          tools: (produced!.toolCalls ?? []).map(c => c.capability),
          // The standing task the turn carried out for the person (D176 item 9), by its id: the question was its text,
          // which stays in the conversation and never here.
          ...(turn.standing ? { standing: { task: turn.standing.task } } : {}),
          // Asked in the pane beside a page (D141): that it was, never the page's subject or its words (D91).
          ...(beside ? { askedBeside: true } : {}),
          // What kind of thing stood open on the page (D136), never which: a read made of a record is among `reads`.
          ...(thing ? { thing: thing.kind } : {}),
          // Every read the turn made through the registry, with its count or that it failed; never a row (D122 item 8).
          ...(turn.reads.length ? { reads: turn.reads } : {}),
          ...(produced!.view ? { view: produced!.view.capability } : {}),
          // An action the assistant filled in (D112 item 8): which one, on which item, and which asks it answered.
          // The values are the conversation's, never the audit row's.
          ...(produced!.draft?.kind === 'action'
            ? {
                drafted: {
                  thread: produced!.draft.threadId,
                  action: produced!.draft.actionId,
                  asks: Object.keys(produced!.draft.values ?? {}),
                },
              }
            : {}),
          // An action about the record that stood open, filled in (D137 item 4): which action, about a record of which
          // read, and which asks it answered. Never the values, and never the record's input, as `thing` never says
          // which thing stood open (D136).
          ...(produced!.recordDraft
            ? {
                drafted: {
                  record: produced!.recordDraft.record.capability,
                  action: produced!.recordDraft.capability,
                  asks: Object.keys(produced!.recordDraft.values),
                },
              }
            : {}),
          // A decision the assistant prepared and nothing sent: which kind (a move or a cancellation), about which
          // meeting. A move's time is the conversation's, as a draft's values are, and the meeting's title is never
          // the audit row's (D91).
          ...(produced!.prepared
            ? { prepared: { kind: produced!.prepared.kind, event: produced!.prepared.event.id } }
            : {}),
          // A tool start the assistant prepared and nothing started (D176 item 3): which tool, and how many of its
          // fields were filled in. Never which fields or a value: those are the answer's alone, and a start's own row
          // is the person's.
          ...(produced!.toolStart
            ? {
                toolStart: {
                  connector: produced!.toolStart.connector,
                  tool: produced!.toolStart.tool,
                  filled: Object.keys(produced!.toolStart.values).length,
                },
              }
            : {}),
          ...(produced!.sources?.length ? { sources: produced!.sources.map(s => s.ref) } : {}),
          ...(cards.length ? { cards } : {}),
          // A work item a propose became in the turn (its own audit row says so too).
          ...(turn.started ? { started: { thread: turn.started.threadId, capability: turn.started.capability } } : {}),
          // The person pressed Stoppa after that item was started: the turn is written with the item as its answer.
          ...(stopped ? { stopped: true } : {}),
          // The model the turn was sent to, whether it answered or the router did (D91), and what the call cost and
          // where its trace is; the text stays in the message, never here.
          ...(turn.called ? { model: turn.called.model.id, modelCall: turn.called.call } : {}),
          // What the call that wrote the conversation's title cost, beside it: never the title or the question.
          ...(titled ? { titleCall: titled.call } : {}),
          ...(fallbackReason ? { fallbackReason } : {}),
          // The model chose another system's assistant for a question that names someone or something of the person's
          // here (D125 item 13), and nothing left Clew: what kind of thing, never which.
          ...(turn.assistantHeld ? { assistantHeld: turn.assistantHeld } : {}),
          // The working material (D176 item 5): how many files the question brought, which reads were kept and with
          // how many rows, and how many times the model looked, counted and drew. Never a name, a query or a value.
          ...(materialAudit ? { material: materialAudit } : {}),
          // What the assistant wrote or took away in the person's own data (D176 item 9), counted: each write has its
          // own row, which says it was the assistant's in this conversation. Never a text or a time.
          ...(ownAudit ? { own: ownAudit } : {}),
          // The action the server carried out for the person under an administrator's rule (D176 item 8): on which
          // item, which action and how the source had answered when the turn ended. The decision's own row is the
          // execution's `execution.approved`, whose actor is the assistant.
          ...(turn.alone ? { alone: turn.alone } : {}),
        },
      });
    });
    const conversation = await thread(persona, conversationId);
    const verbs: Verb[] | undefined = resolved.primaryThread
      ? verbsFor(produced.draft?.thread ?? resolved.primaryThread)
      : undefined;
    return {
      conversationId,
      thread: conversation,
      shape: produced.shape,
      assistant: produced.assistant,
      answer: { body: produced.body, source: produced.source, at },
      ...(produced.view ? { view: produced.view } : {}),
      ...(produced.forslag ? { forslag: produced.forslag } : {}),
      // The item a draft is drawn on was read before the answer was written. It is sent as it is read now: a reply in
      // it about somebody the asker may no longer be asked about does not ride along (D150).
      // One whose draft was written on it is read again, so the browser decides on the version the item has now.
      ...(produced.draft
        ? {
            draft: {
              ...produced.draft,
              thread: await sentAsRead(
                registry,
                persona,
                (itemDraft && (await access.read(persona, itemDraft.threadId))) || produced.draft.thread,
              ),
            },
          }
        : {}),
      ...(produced.recordDraft ? { recordDraft: produced.recordDraft } : {}),
      ...(produced.prepared ? { prepared: produced.prepared } : {}),
      // A prepared tool start is the stored answer's (`MessageMeta.toolStart`), read from the conversation as any
      // answer's start is, a repeated turn key's included (`written`).
      clewActions: produced.clewActions,
      ...(verbs ? { verbs } : {}),
      followUps: produced.followUps.slice(0, 3),
      ...(produced.sources?.length ? { sources: produced.sources } : {}),
      ...(produced.model ? { model: produced.model } : {}),
    };
  }
  /** Kept for the first-session routes: a question is one conversation turn. */
  async function ask(persona: AuthenticatedContext, question: string): Promise<Thread> {
    return (await converse(persona, { text: question })).thread;
  }
  /** A reply in a card keeps today's in-card router; a reply in a question thread is a conversation turn. */
  async function reply(persona: AuthenticatedContext, threadId: string, body: string): Promise<Thread> {
    const current = await access.read(persona, threadId);
    if (!current) throw new InputError('Ärendet finns inte.');
    if (current.kind === 'question') return (await converse(persona, { text: body, conversationId: threadId })).thread;
    const chipped = await converse(persona, {
      text: body,
      chips: [{ ref: 'thread:' + threadId, kind: 'thread', label: current.title }],
    });
    const at = clock().toISOString();
    // The item's copy of an answer about somebody is about them too (D150): it carries the record the conversation's
    // answer was saved with, read as stored, so the copy is withheld when the answer is. The record is that of the very
    // answer copied, found by when it was saved and what it said: another answer may have been written in the
    // conversation since. Where it cannot be found, the copy is kept as about more than Clew can tell.
    const saved = ((await store.readThread(persona.id, chipped.conversationId))?.messages ?? []).find(
      m => m.role === 'assistant' && m.createdAt === chipped.answer.at && m.body === chipped.answer.body,
    );
    const answered = saved
      ? saved.meta?.access
      : {
          connectors: [],
          capabilities: [],
          authorizationVersion: persona.authorizationVersion,
          aboutMore: true as const,
        };
    await store.transaction(async tx => {
      await tx.addMessage(threadId, { role: 'user', body, at });
      await tx.addMessage(threadId, {
        role: 'assistant',
        body: chipped.answer.body,
        at,
        meta: {
          shape: chipped.shape,
          assistant: chipped.assistant,
          source: chipped.answer.source,
          ...(chipped.model ? { model: chipped.model } : {}),
          ...(answered?.about?.length || answered?.aboutMore ? { access: answered } : {}),
        },
      });
      await tx.writeAudit({
        actor: persona.principal.id,
        action: 'thread.replied',
        subject: 'thread:' + threadId,
        at,
        details: { conversation: chipped.conversationId },
      });
    });
    return thread(persona, threadId);
  }
  return {
    converse,
    writtenTurn,
    ask,
    reply,
    /** What the assistant may fill in for what stands open, said in the pane before anything is asked (D138 item 7). */
    reach,
    /** The conversation's page marks a conversation asked beside a page as opened (D141 rule 6); idempotent. */
    markOpened: openedPath(deps),
    listObjects: (persona: AuthenticatedContext, q: string, near: string[] = []) => listObjects(deps, persona, q, near),
    /** The assistants of other systems the person may hand a conversation to; none when no source has any for them. */
    listAssistants: async (persona: AuthenticatedContext) => (await deps.handover?.list(persona)) ?? [],
  };
}
export type AssistantUsecases = ReturnType<typeof assistantUsecases>;
