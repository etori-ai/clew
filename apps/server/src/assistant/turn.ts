import type {
  AboutSubject,
  AskValues,
  AuthenticatedContext,
  EvidenceRead,
  ModelCall,
  ModelRef,
  StandaloneAction,
  Thread,
  TurnEvent,
  TurnStep,
  View,
} from '@clew/contracts';
import { viewRows } from '@clew/contracts';
import { audiencedActorOf, CapabilityError, CLEW_SOURCE } from '@clew/connectors';
import { InputError } from '../context';
import type { threadAccess } from '../threads/access';
import type { AloneOutcome, AssistantDeps } from './ports';
import type { TitleCall } from './title';
import type { MaterialSession } from './material';
import type { Consult, HeldFor } from './consult';
import { turnActs, whenWords, type OwnSession, type TurnActs } from './own';
import { ACTION_MISSING, ACTION_UNSTARTED, parseActionId } from './actions';
import type { ClewTool } from './model';
import { PREPARE_TOOL } from './tools';
import type { itemDrafts, StartedItem } from './item-drafts';
import { evidenceOf, type EvidenceRequest } from './evidence';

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
export type TurnRead = { capability: string; rows?: number; failed?: true };
/**
 * One turn's way out: its events, its stop signal, the capability runner that reports each read as a step, and the
 * reads it made, in order.
 */
export interface Turn {
  decisionContext: ReturnType<typeof decisionContext>;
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
   * What the answer rests on (`MessageMeta.evidence`, `evidenceOf`): every read the turn asked for, in the order first
   * asked and the same request once, with its count or that it failed, and the input of a read that declares its view,
   * so the person can open it again under the answer. At most `EVIDENCE_MAX`, the request the answer's `view` was read
   * with among them. The saved answer's alone: the audit row, a log line and a later prompt have `reads`, never an input.
   */
  evidence: (view?: { capability: string; input: unknown }) => EvidenceRead[];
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
  started?: StartedItem;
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
  /** The item holding this turn's one automatic decision, including an in-flight or uncertain decision. */
  reservedDecision?: string;
  /** The action the server carried out for the person under an administrator's rule, at most one a turn. */
  alone?: { thread: string; capability: string; state: Extract<AloneOutcome, { acted: true }>['state'] };
  /**
   * The conversation the turn is written in, set when it is read: `id` is its id, the new one's given once, and
   * `stored` is for an external decision that must name an existing conversation. Local edits use `id` only.
   */
  conversation?: { id: () => string; stored: () => Promise<string> };
  /**
   * The standing task this turn carries out (D176 item 9, `ConverseOptions.standing`), by its id: the turn reads and may
   * prepare, writes nothing in the person's own data and carries nothing out under an administrator's rule.
   */
  standing?: { task: string };
  /** The earlier answer this turn refreshes (D181, `ConverseOptions.refresh`), by its message id: the turn only reads. */
  refresh?: { of: string };
  /**
   * The title Clew's model is writing for the conversation this turn starts (`title.ts`), asked beside the turn's own
   * call once a model is resolved: its outcome never rejects, and a turn that ends without an answer stops it.
   */
  title?: TitleCall;
}
/**
 * What only the server says about a turn, never read from `ConversationInput`, which a browser sends. `standing`: the
 * turn carries out a standing task the person set earlier (D176 item 9), named by its id; the question is the task's
 * text and the persona is a system context for the person, who is present but not watching this turn. `refresh`: the
 * person asked for a fresh answer to the earlier answer `of` (D181); the question is that answer's own, and the turn
 * makes reads and nothing else, whatever its model asks for.
 */
export interface ConverseOptions {
  standing?: { task: string };
  refresh?: { of: string };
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
const ALONE_BY = 'Clew skickade åtgärden med personens mandat inom administratörens regler.';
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
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** The work items a read's rows are (`ref: 'thread:<id>'`, as the person's own list of work answers them), by id. */
function workRefs(view: View | undefined, output: unknown): Set<string> {
  const rows = view ? viewRows(view, output) : isRecord(output) ? output.rows : undefined;
  const ids = (Array.isArray(rows) ? rows : []).flatMap(row =>
    isRecord(row) && typeof row.ref === 'string' && row.ref.startsWith('thread:') ? [row.ref.slice(7)] : [],
  );
  return new Set(ids);
}
/**
 * Only a positively checked first prompt can be eligible. As soon as a source call starts, even a parallel
 * one whose output has not arrived, the rest of the turn can prepare drafts only. Never inspect the wording
 * of a source to decide whether to trust it. A new assessment cannot reopen a closed turn.
 */
export function decisionContext() {
  let state: 'unchecked' | 'eligible' | 'review' = 'unchecked';
  return {
    assess(clean: boolean) {
      if (state === 'unchecked') state = clean ? 'eligible' : 'review';
    },
    requireReview() {
      state = 'review';
    },
    eligible: () => state === 'eligible',
    // All local tools are potential sources, including consultations, forms and catalogue search.
    // Only a direct request to prepare an action with values can reach the decision path without prior data.
    guard(tool: ClewTool): ClewTool {
      return {
        ...tool,
        execute: async (input, call) => {
          if (tool.name !== PREPARE_TOOL || !parseActionId(input.tool) || !isRecord(input.values)) state = 'review';
          try {
            return await tool.execute(input, call);
          } finally {
            state = 'review';
          }
        },
      };
    },
  };
}

/** Keep listeners, reads, draft state and the single decision reservation private to each turn. */
export function turnRunner(
  deps: Pick<AssistantDeps, 'registry' | 'clock' | 'start' | 'run' | 'actions' | 'alone' | 'log'>,
  access: Pick<ReturnType<typeof threadAccess>, 'list'>,
  standingOf: ReturnType<typeof itemDrafts>['standingOf'],
) {
  const { registry, clock } = deps;
  /** The turn's runner (D36): every capability it reads is a step, running and then complete with its time, named by the registry's title and source. */
  return function turnFor(persona: AuthenticatedContext, observer: TurnObserver, opts: ConverseOptions = {}): Turn {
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
    // Every read request as it was asked and how it ended, for what the answer rests on (`Turn.evidence`): kept in the
    // turn and never told to anybody but the saved answer.
    const asked: EvidenceRequest[] = [];
    const run = async <O = unknown>(name: string, input: unknown, by?: { model: string }): Promise<O> => {
      // The boundary of a refresh (D181), whoever asks: a propose or an execute reaches neither the registry nor a start.
      if (turn.refresh && registry.find(name)?.capability.kind !== 'read')
        throw new CapabilityError('Ett svar som uppdateras får bara läsa.', 'denied');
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
      if (!proposed) turn.decisionContext.requireReview();
      // A read's place among what the answer rests on is where it was asked, whenever it answers. A connected system is
      // a connector `remoteConnector` built from a manifest, which always names its protocol (D60); any other read is
      // taken as Clew's own, made in process, counting what the assistant may have (`EvidenceRead.modelScope`).
      const found = proposed ? undefined : registry.find(name);
      const request: EvidenceRequest | undefined = proposed
        ? undefined
        : {
            capability: name,
            input,
            declared: !!found?.capability.view,
            connected: found !== undefined && found.connector.protocol !== undefined,
          };
      if (request) asked.push(request);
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
        if (request) request.outcome = rows !== undefined ? { rows } : {};
        // D150: rows that are the person's own work items (`clew.work`) are items the turn was given the title of. Clew
        // holds each of them and whom it names, so an answer that lists them is about those people.
        const listed = workRefs(view, output);
        if (listed.size)
          titled.push(...(await access.list(persona, clock().toISOString())).filter(t => listed.has(t.id)));
        return output;
      } catch (e) {
        emit({ type: 'step', step: { ...step, status: 'error', ms: took() } });
        if (!proposed) reads.push({ capability: name, failed: true });
        // A read that answered stays the answer when what follows it fails.
        if (request && !request.outcome) request.outcome = { failed: true };
        throw e;
      } finally {
        // The output of even a proposal can contain a source's suggestions or error text.
        turn.decisionContext.requireReview();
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
      if (turn.refresh) return { prepared: false, note: ACTION_MISSING };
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
      const standing = await standingOf(persona, turn.started, turn.history);
      // Nothing the action requires remains: under an administrator's rule the server may carry it out for the person
      // (D176 item 8), once in a turn and only for a propose the model called. The model is told what was done.
      // Not under the rule, or not whole, the item waits for the person as before; a decision the path refused is said.
      if (standing.standing?.suggested.length) turn.decisionContext.requireReview();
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
      if (!deps.alone || !turn.conversation) return undefined;
      if (turn.reservedDecision !== undefined)
        return turn.reservedDecision === threadId && !turn.alone ? { unsure: true } : undefined;
      if (turn.standing || turn.refresh || turn.signal?.aborted || !turn.decisionContext.eligible()) return undefined;
      if (!turn.acts.reserve()) return undefined;
      // Parallel calls can start distinct items. Claim the decision before awaiting the port and release it only
      // on an explicit refusal. A lost reply can still mean that the ledger approved the action.
      turn.reservedDecision = threadId;
      try {
        const conversation = await turn.conversation.stored();
        // Another tool may have run while the conversation was being stored. No await before the port.
        if (turn.signal?.aborted || !turn.decisionContext.eligible()) {
          delete turn.reservedDecision;
          turn.acts.settle();
          return undefined;
        }
        const outcome = await deps.alone(persona, { threadId, values }, { conversation, model });
        if (!outcome.acted) {
          delete turn.reservedDecision;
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
      decisionContext: decisionContext(),
      emit,
      signal: observer.signal,
      run,
      reads,
      evidence: view => evidenceOf(asked, view),
      about,
      items: [],
      titled,
      consulted: [],
      step: nextStep,
      acts: turnActs(),
      startAction,
      ...(opts.standing ? { standing: { task: opts.standing.task } } : {}),
      ...(opts.refresh ? { refresh: { of: opts.refresh.of } } : {}),
    };
    return turn;
  };
}
