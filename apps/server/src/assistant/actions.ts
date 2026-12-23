import type { Ask, AskValues, StandaloneAction } from '@clew/contracts';
import { answersOf } from '@clew/connectors';
import { actionId, sourceLine } from './context';

/**
 * The actions that stand by themselves as the model reaches them (D176 item 3, the `action` row; item 4): data in the
 * catalogue, never a model tool. `clew.find` finds them by their title and description as it finds a tool of the tools
 * profile, each by an id the model hands back and with what it asks; `clew.prepare` takes the id and the values the
 * person gave, and the turn starts the work item through the person's own start of the action (`AssistantDeps.actions`),
 * with nothing sent: an execute is the item's one button, which the person presses, or which the server decides under
 * an administrator's rule (D176 item 8). Pure: no I/O, no clock.
 */

/** What an action's id starts with (`actionId`), so `clew.prepare` tells it from a tool's (`<connector>:<ref>`). */
const ACTION_ID = actionId('');
/** The capability an action's id names, or undefined when it is not one. */
export function parseActionId(id: unknown): string | undefined {
  if (typeof id !== 'string') return undefined;
  const trimmed = id.trim();
  if (!trimmed.startsWith(ACTION_ID)) return undefined;
  const capability = trimmed.slice(ACTION_ID.length).trim();
  return capability || undefined;
}

const said = (text: string, max = 200) => sourceLine(text, max);
const LABEL_MAX = 200;
const DESCRIPTION_MAX = 400;

/** What an ask takes, in words, with the format an answer must have. */
function askWords(ask: Ask): string {
  switch (ask.kind) {
    case 'meeting':
      return `en starttid i svensk tid, skriven ÅÅÅÅ-MM-DDTHH:MM, för ett möte på ${ask.durationMinutes} minuter`;
    case 'date':
      return 'ett datum, skrivet ÅÅÅÅ-MM-DD';
    case 'choice':
      return 'ett av alternativen: ange alternativets värde';
    case 'long-text':
      return 'text, gärna flera meningar';
    default:
      return 'text på en rad';
  }
}
/** One ask as the model reads it: the key to answer it under, its label, what it takes, whether it is required. */
const askOfAction = (ask: Ask) => ({
  nyckel: ask.property,
  fält: said(ask.label, LABEL_MAX),
  tar: askWords(ask),
  krävs: ask.required,
  ...(ask.kind === 'choice'
    ? { alternativ: ask.options.map(o => ({ värde: said(o.value), etikett: said(o.label, LABEL_MAX) })) }
    : {}),
});
/** An action as `clew.find` answers it: its id, its name, its system, what it does and what it asks. */
export const foundAction = (action: StandaloneAction) => ({
  id: actionId(action.capability),
  namn: said(action.title),
  system: said(action.source),
  gör: said(action.description, DESCRIPTION_MAX),
  frågar: action.path.asks.map(askOfAction),
});

/** What the model is told of the actions a search found: it never sends one; it may prepare one. */
export const ACTIONS_NOTE =
  'En åtgärd skickar du aldrig själv. Vill personen ha den gjord: förbered den med clew__prepare, åtgärdens id som tool och values med det personen har sagt, med fältets nyckel som nyckel. Personen granskar och skickar den själv, om inte Clew säger att Clew har skickat den. Skriv aldrig id:t i svaret.';
/** What the model is told when the id names no action the person may start with the assistant. */
export const ACTION_MISSING = 'Åtgärden finns inte för personen. Säg det, och gissa aldrig vad den skulle ha gjort.';
/** What the model is told when the work item could not be started, whichever the reason. */
export const ACTION_UNSTARTED =
  'Åtgärden gick inte att förbereda just nu. Säg det, och att personen kan starta den själv.';
/** What the model is told when an action is asked for with only its id: what it asks, and that nothing is prepared. */
export const ACTION_ASKS_NOTE =
  'Inget är förberett ännu. Anropa clew__prepare igen med samma id och values: svaren du kan ge utifrån det personen har sagt, med fältets nyckel som nyckel. Hitta aldrig på ett svar.';

/** An answer that says nothing: what the person did not say is left for them to fill in. */
const empty = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && !value.trim());

/**
 * The model's values for an action's asks, each checked as the decision checks it (`answersOf`, with the capability's
 * input schema): what fits stands, by its ask's property; a value for something the action does not ask, and one that
 * does not fit its ask, is left out and named with the reason in Swedish; an empty value is not given. `remaining`: the
 * required asks still without an answer, by their labels.
 */
export function actionValues(
  action: StandaloneAction,
  given: Record<string, unknown>,
  now: string,
  input?: unknown,
): { values: AskValues; leftOut: Array<{ fält: string; varför: string }>; remaining: string[] } {
  const values: AskValues = {};
  const leftOut: Array<{ fält: string; varför: string }> = [];
  for (const [key, value] of Object.entries(given)) {
    const ask = action.path.asks.find(a => a.property === key);
    if (!ask) {
      leftOut.push({ fält: said(key, 64), varför: 'Åtgärden frågar inte efter det.' });
      continue;
    }
    if (empty(value)) continue;
    if (typeof value !== 'string') {
      leftOut.push({ fält: said(ask.label, LABEL_MAX), varför: 'Svaret ska vara text.' });
      continue;
    }
    // A choice named by its label is its value, as the person would mean it.
    const named =
      ask.kind === 'choice'
        ? (ask.options.find(o => o.value === value) ??
          ask.options.find(o => o.label.trim().toLocaleLowerCase('sv') === value.trim().toLocaleLowerCase('sv')))
        : undefined;
    const one = answersOf([ask], { [ask.property]: named ? named.value : value }, now, input);
    if ('problem' in one) leftOut.push({ fält: said(ask.label, LABEL_MAX), varför: one.problem });
    else if (one.answers[ask.property] !== undefined) values[ask.property] = one.answers[ask.property]!;
  }
  const remaining = action.path.asks.filter(a => a.required && !(a.property in values)).map(a => said(a.label));
  return { values, leftOut, remaining };
}

/** What an action asks, as `clew.prepare` answers its id alone. */
export const actionAsks = (action: StandaloneAction) => ({
  åtgärd: said(action.title),
  system: said(action.source),
  gör: said(action.description, DESCRIPTION_MAX),
  frågar: action.path.asks.map(askOfAction),
  note: ACTION_ASKS_NOTE,
});
