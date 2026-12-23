import {
  CONSULTS_MAX,
  handoversOf,
  type AuthenticatedContext,
  type ConsultedAnswer,
  type Handover,
  type HandoverAssistant,
  type TurnEvent,
  type TurnStep,
} from '@clew/contracts';
import type { CapabilityError } from '@clew/connectors';
import type { ThreadStore } from '../threads/model';
import { TurnStopped } from './domain';
import { askAssistant, HANDOVER_STEP } from './handover';
import type { ClewTool } from './model';
import type { AssistantDeps } from './ports';

/**
 * Consulting another system's assistant in the middle of Clew's own turn (D176 item 3, step 3; D177 item 9). The model
 * names one of the assistants the person may ask, and nothing else: what is sent is the person's message exactly as
 * they wrote it, with nothing attached (D125 items 4 and 10). Where an administrator has let the assistant's connection
 * be consulted without asking (`Registry.consultsUnasked`), it is asked at once and its answer is kept and drawn as that
 * assistant's own, unchanged; Clew's model is handed it as material, cut to `CONSULT_MATERIAL_MAX`, and may add only
 * what its own reads add. Anywhere else the choice ends the turn with the offer to the person, as the hand-over tool did
 * (D125 item 11). A question that names someone the person manages or one of their cards (D125 item 13) is neither sent
 * nor offered. One assistant at a time, `CONSULTS_MAX` in a turn, each once, each under a limit of its own.
 */
export const CONSULT_TOOL = 'clew.consult';
/** How long one consult may take, from the question to the answer's end (D177 item 9); then it has not answered. */
export const CONSULT_MS = 45_000;
/**
 * The most of a consulted answer Clew's model is handed as material: enough for a routine and its steps, a fraction of
 * the 60 000 characters Clew keeps of an answer, so two consults and the turn's own reads still fit the model's context.
 */
export const CONSULT_MATERIAL_MAX = 6_000;
const CUT = ' … (förkortat)';

/** One consult of a turn, as the turn keeps it and its audit row says it. */
export interface Consult {
  answer: ConsultedAnswer;
  connector: string;
  /** The exchange with the assistant continued the conversation its source keeps. */
  continued: boolean;
  /** The source's key for the conversation it keeps now, for the next question to continue. */
  session?: string;
  /** The kind of failure, when the assistant did not answer, or `stopped` when the person stopped the turn meanwhile. */
  failed?: CapabilityError['code'] | 'stopped';
  ms: number;
}
/** What D125 item 13 holds a question for, by kind, never which person or card. */
export type HeldFor = 'person' | 'card';

/**
 * The audit row `conversation.consulted` of one consult (D177 item 9), committed with the turn: which assistant, its
 * connection, new or continued session, that it was consulted directly, how many sources the answer cited, how long it
 * took, whether it was cut or failed. Never a word of the question or the answer.
 */
export const consultAudit = (c: Consult) => ({
  assistant: c.answer.assistant,
  connector: c.connector,
  session: c.continued ? 'continued' : 'new',
  direct: true,
  cites: c.answer.cites?.length ?? 0,
  ms: c.ms,
  ...(c.answer.cut ? { cut: true } : {}),
  ...(c.failed ? { failed: c.failed } : {}),
});

const NOT_FOUND = 'Den assistenten finns inte för personen. Svara själv.';
const HELD =
  'Inget har lämnat Clew: frågan nämner någon eller något som hör hemma här, och skickas inte till en assistent i ett annat system. Svara själv med dina verktyg.';
const ONE_AT_A_TIME =
  'En assistent i taget: inget skickades till den här. Vänta på svaret från den första, och fråga den här i ett senare steg om det behövs.';
const MAX = `Högst ${CONSULTS_MAX} assistenter frågas i en och samma fråga, och inget skickades till den här. Svara med det du har.`;
/** What the model is told with a consulted answer: it already stands with the person, as the assistant's own. */
const consultedNote = (name: string) =>
  `Svaret står redan hos personen som ${name}s eget, oförändrat, med dess källor. Upprepa det aldrig och skriv det aldrig som ditt eget. Lägg bara kort till det dina egna verktyg ger, eller skriv inget mer. Påstå aldrig att du har kontrollerat det som står i svaret.`;

/** A consulted answer as material for Clew's model: at most `CONSULT_MATERIAL_MAX` characters, and the cut said. */
export function consultedMaterial(answer: ConsultedAnswer) {
  const chars = [...answer.body];
  const cut = chars.length > CONSULT_MATERIAL_MAX;
  return {
    consulted: true,
    assistent: answer.name,
    system: answer.source,
    svar: cut
      ? chars
          .slice(0, CONSULT_MATERIAL_MAX - CUT.length)
          .join('')
          .trimEnd() + CUT
      : answer.body,
    ...(cut || answer.cut ? { förkortat: true } : {}),
    källor: answer.cites?.length ?? 0,
    note: consultedNote(answer.name),
  };
}

/**
 * `clew.consult`, the model's one tool for other systems' assistants (D176 item 4: one call per specialist, never a
 * tool each). Its input is an assistant's id from the turn's list and nothing more: the question is not the model's to
 * write. What a call comes to:
 * - an id the person may not ask: refused;
 * - a question the turn holds (`held`, D125 item 13): nothing is sent or offered, and the model answers itself;
 * - an assistant whose connection asks the person first (`direct` false): the choice is heard (`offered`) and the turn
 *   ends with the offer, as before; once one is heard, every later call is told so and nothing more happens, and none
 *   is offered once an assistant has answered in the turn, since the offer would end the turn without that answer;
 * - an assistant consulted directly: asked now (`consult`), one at a time and only one in a step (`call.step`, the same
 *   for every call of one step), `CONSULTS_MAX` in a turn and each once. Its answer is handed back as material; one
 *   that did not answer is said to have not answered; `consult` answering undefined is a question already sent under
 *   the turn's key, which is not sent again.
 */
export function consultTool(options: {
  assistants: readonly HandoverAssistant[];
  /** Whether this assistant's connection is consulted without asking the person (`Registry.consultsUnasked`). */
  direct: (assistant: HandoverAssistant) => boolean;
  held?: HeldFor;
  consult: (assistant: HandoverAssistant) => Promise<ConsultedAnswer | undefined>;
  offered: (assistant: HandoverAssistant) => void;
  /** The question was held, and nothing left Clew. */
  heldFor: (about: HeldFor) => void;
}): ClewTool {
  let offer: HandoverAssistant | undefined;
  let running = false;
  let lastStep: number | undefined;
  const asked = new Set<string>();
  return {
    name: CONSULT_TOOL,
    description:
      'Fråga en assistent i ett annat system om personens fråga. Använd det för frågor om regler, avtal, villkor, ' +
      'rutiner och annan allmän kunskap inom assistentens område enligt dess beskrivning, före sökning. Aldrig för ' +
      'frågor om personens egna uppgifter här. Du anger bara assistentens id: personens meddelande skickas precis som ' +
      'det skrevs, och inget annat. En assistent som rådfrågas direkt svarar med en gång och du får svaret som ' +
      'underlag; för en annan får personen först välja om frågan ska skickas, och då skriver du inget eget svar.',
    input: {
      type: 'object',
      properties: {
        assistant: {
          type: 'string',
          enum: options.assistants.map(a => a.id),
          description: 'Assistentens id, som det står vid assistenten.',
        },
      },
      required: ['assistant'],
      additionalProperties: false,
    },
    execute: async (input, call) => {
      const found = options.assistants.find(a => a.id === input.assistant);
      if (!found) return { handed: false, note: NOT_FOUND };
      if (offer)
        return {
          handed: true,
          note: `Personen får redan välja om frågan ska lämnas till ${offer.name}. Skriv inget mer.`,
        };
      if (options.held) {
        options.heldFor(options.held);
        return { handed: false, note: HELD };
      }
      if (!options.direct(found)) {
        if (asked.size)
          return {
            handed: false,
            note: `${found.name} kan inte föreslås när en annan assistent redan har svarat på frågan. Svara själv.`,
          };
        offer = found;
        options.offered(found);
        return { handed: true, note: `Personen får välja om frågan ska lämnas till ${found.name}. Skriv inget mer.` };
      }
      if (running || (call?.step !== undefined && call.step === lastStep))
        return { consulted: false, note: ONE_AT_A_TIME };
      if (asked.has(found.id))
        return { consulted: false, note: `${found.name} har redan fått frågan. Fråga den inte igen.` };
      if (asked.size >= CONSULTS_MAX) return { consulted: false, note: MAX };
      running = true;
      lastStep = call?.step;
      asked.add(found.id);
      let answer: ConsultedAnswer | undefined;
      try {
        answer = await options.consult(found);
      } finally {
        running = false;
      }
      if (!answer)
        return {
          consulted: false,
          note: `Frågan har redan skickats till ${found.name} en gång och skickas inte igen. Svara själv, eller säg att svaret inte gick att hämta här.`,
        };
      if (answer.failed)
        return {
          consulted: false,
          note: `${found.name} svarade inte. Svara själv med dina verktyg, eller säg att svaret inte gick att få.`,
        };
      return consultedMaterial(answer);
    },
  };
}

/**
 * The consults of one turn (D177 item 9): `consult` asks one assistant now, as the person, with their message as they
 * wrote it (`askAssistant`, shared with the hand-over), and `done` holds every consult that ended, in the order asked.
 * A keyed turn (`key`) reserves each question before it is sent (`claimHandover`, per assistant), so the same question
 * never reaches the source twice for one key, whatever became of the turn the first time. While it is asked the turn
 * hears it as that assistant's answer (`consult` events, the first with nothing in it so the surface stands before the
 * first word) and as a step, "Frågar …", which is no read of the turn's; then the answer as it is kept (`consulted`).
 * The model's own time stands still meanwhile (`paused`), and the consult has its own limit (`limitMs`).
 */
export function consultation(
  deps: {
    outside: NonNullable<AssistantDeps['handover']>;
    store: Pick<ThreadStore, 'claimHandover'>;
    clock: () => Date;
    limitMs: number;
  },
  turn: {
    persona: AuthenticatedContext;
    /** The person's message as they wrote it: all that is sent. */
    text: string;
    key?: string;
    /** What the conversation remembers of the assistants it has an exchange with (`thread.handover`). */
    kept?: Handover | null;
    emit: (event: TurnEvent) => void;
    /** The turn's next step id. */
    step: () => string;
    signal?: AbortSignal;
    paused: <T>(work: () => Promise<T>) => Promise<T>;
  },
) {
  const done: Consult[] = [];
  async function consult(assistant: HandoverAssistant): Promise<ConsultedAnswer | undefined> {
    if (turn.key && !(await deps.store.claimHandover(`${turn.key}:consult:${assistant.id}`, turn.persona.id)))
      return undefined;
    const who = { id: assistant.id, name: assistant.name, source: assistant.source };
    const mine = handoversOf(turn.kept).find(h => h.assistant === assistant.id);
    const step: Omit<TurnStep, 'status'> = {
      id: turn.step(),
      capability: HANDOVER_STEP,
      title: `Frågar ${assistant.name}`,
      source: assistant.source,
    };
    turn.emit({ type: 'consult', assistant: who, delta: '' });
    turn.emit({ type: 'step', step: { ...step, status: 'running' } });
    const started = deps.clock().getTime();
    const took = () => Math.max(0, deps.clock().getTime() - started);
    const connector = assistant.id.slice(0, assistant.id.indexOf(':'));
    let asked: Awaited<ReturnType<typeof askAssistant>>;
    try {
      asked = await turn.paused(() =>
        askAssistant(
          deps.outside,
          turn.persona,
          who,
          turn.text,
          mine,
          (delta, reset) =>
            turn.emit(
              reset
                ? { type: 'consult', assistant: who, delta, reset: true }
                : { type: 'consult', assistant: who, delta },
            ),
          { kind: 'consult', limitMs: deps.limitMs },
          turn.signal,
        ),
      );
    } catch (e) {
      // Stopped by the person while it answered: the question left Clew all the same, and the turn's record says so.
      if (e instanceof TurnStopped)
        done.push({
          answer: { assistant: assistant.id, name: assistant.name, source: assistant.source, body: '', failed: true },
          connector,
          continued: !!mine?.session,
          failed: 'stopped',
          ms: took(),
        });
      throw e;
    }
    const ms = took();
    turn.emit({ type: 'step', step: { ...step, status: asked.failed ? 'error' : 'complete', ms } });
    const answer: ConsultedAnswer = {
      assistant: assistant.id,
      name: assistant.name,
      source: assistant.source,
      body: asked.body,
      ...(asked.link ? { link: asked.link } : {}),
      ...(asked.cites.length ? { cites: asked.cites } : {}),
      ...(asked.failed ? { failed: true as const } : {}),
      ...(asked.cut ? { cut: true as const } : {}),
    };
    turn.emit({ type: 'consulted', answer });
    done.push({
      answer,
      connector,
      continued: !!mine?.session,
      ...(asked.session ? { session: asked.session } : {}),
      ...(asked.failed ? { failed: asked.failed } : {}),
      ms,
    });
    return answer;
  }
  return { consult, done };
}

/**
 * The model's own time in a turn (`TURN_MS`), which a consult holds (D177 item 9): `signal` fires once the model has had
 * `ms` of the turn outside its consults; `paused` runs a consult with that time standing still; `extend` gives the
 * model more of it (a turn that computes on working material, D176 item 5); `end` clears it.
 */
export function modelTime(ms: number, now: () => number) {
  const controller = new AbortController();
  let left = ms;
  let since = now();
  let ended = false;
  let ticking = true;
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => controller.abort(), left);
  return {
    signal: controller.signal,
    async paused<T>(work: () => Promise<T>): Promise<T> {
      clearTimeout(timer);
      ticking = false;
      left -= now() - since;
      try {
        return await work();
      } finally {
        since = now();
        if (!ended && !controller.signal.aborted) {
          timer = setTimeout(() => controller.abort(), Math.max(0, left));
          ticking = true;
        }
      }
    },
    extend(more: number) {
      if (ended || controller.signal.aborted) return;
      left += more;
      if (!ticking) return;
      clearTimeout(timer);
      left -= now() - since;
      since = now();
      timer = setTimeout(() => controller.abort(), Math.max(0, left));
    },
    end() {
      ended = true;
      clearTimeout(timer);
    },
  };
}
