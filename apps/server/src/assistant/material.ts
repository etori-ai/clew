import { CapabilityError, readsSummary, tableLines, tableOf, type WorkbenchHolder } from '@clew/connectors';
import type {
  AboutSubject,
  AuthenticatedContext,
  MaterialRef,
  MaterialStep,
  MessageMaterial,
  ThreadMessage,
  TurnEvent,
  TurnStep,
  View,
  ViewRef,
} from '@clew/contracts';
import {
  WORKBENCH_ITEMS_MAX,
  WORKBENCH_JOINED_MAX,
  WORKBENCH_SQL_MAX,
  WORKBENCH_TABLE_MEDIA,
  type WorkbenchChartInput,
  type WorkbenchInspection,
  type WorkbenchItem,
  type WorkbenchQueryInput,
  type WorkbenchResult,
} from '@clew/contracts/workbench';
import { InputError } from '../context';
import { TOOL_UNANSWERED, type ClewTool } from './model';
import type { WorkbenchPort } from './ports';
import { bounded, isSpace, MATERIAL_READ_MS, materialRef, spaceOf } from './workingset';

/**
 * A turn's working material (D176 item 5): the tables of the conversation's space that the model may ask, by a short
 * name of the turn's own (`handleOf`), never by a ref, a space or an address; Clew's three model tools that ask them
 * (`clew.inspect`, `clew.query`, `clew.chart`); a read too long for the model kept as a table (`keep`); and the record
 * of what the turn did with them, for the person (steps), the conversation (`MessageMeta.material`,
 * `MessageMeta.materialSteps`, a chart's view) and the audit row (counts alone). A query, a column, a cell, a name and
 * a problem the engine answered are the model's alone: none of them is logged, put in an audit row or kept anywhere
 * but where the person reads it.
 */

export const INSPECT_TOOL = 'clew.inspect';
export const QUERY_TOOL = 'clew.query';
export const CHART_TOOL = 'clew.chart';
/** The step a kept read is shown as: never a tool, only the capability its step is named by. */
export const KEEP_STEP = 'clew.keep';
export const MATERIAL_TOOLS: readonly string[] = [INSPECT_TOOL, QUERY_TOOL, CHART_TOOL];
/**
 * How many of a turn's steps may call tools once it computes on working material (`TOOL_STEPS` otherwise): look at a
 * table, ask it, mend a query the engine refused, ask again and draw, with reads before and after.
 */
export const MATERIAL_STEPS = 8;
/** How long a turn that computes on working material may take (`TURN_MS` otherwise): every query is a round trip. */
export const MATERIAL_TURN_MS = 120_000;
/**
 * The longest query a chart is drawn by. The chart is drawn again from its view's input through `/api/cap`, whose body
 * is bounded at 8 000 characters; the query, its title and the refs must fit in it with room to spare.
 */
export const CHART_SQL_MAX = 4_000;
/** The body `/api/cap` takes at most (`textOfAtMost`), less room for the envelope: a chart's input must fit in it. */
const CHART_INPUT_BYTES_MAX = 7_500;
/** How many rows of a query's answer the model is given, and in how many characters at most. */
export const QUERY_ROWS_TOLD = 50;
export const QUERY_CHARS_TOLD = 6_000;
/** How many characters of a table's inspection the model is given at most. */
export const INSPECTION_CHARS_TOLD = 8_000;
/** The longest text of one cell the model is given in a query's answer. */
const CELL_TOLD = 500;
/** How many categories and values of a chart the model is told, to describe what it drew. */
const CHART_TOLD = 30;
/** The longest handle: what a joined table's `as` takes. */
const HANDLE_MAX = 31;
const NAME_MAX = 200;

/**
 * The name the model asks a table by (D176 item 5): its name in lower case without its ending, letters without
 * accents (å and ä as a, ö as o), anything else as `_`, starting with a letter, never `t` (the table a query asks), and
 * unique among `taken` by a number after it. A kept table is named by the title of its read. Deterministic, so the same
 * material in the same order is named the same in every turn.
 */
export function handleOf(name: string, kind: 'file' | 'table', taken: ReadonlySet<string>): string {
  const base = (kind === 'file' ? name.replace(/\.(csv|tsv|xlsx)$/i, '') : (name.split(' · ')[0] ?? name))
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  let handle = /^[a-z]/.test(base) ? base : `tabell${base ? '_' + base : ''}`;
  if (handle === 't') handle = 'tabell_t';
  handle = handle.slice(0, HANDLE_MAX - 3).replace(/_+$/, '');
  let unique = handle;
  for (let n = 2; taken.has(unique); n++) unique = `${handle}_${n}`;
  return unique;
}
/** The name a kept table goes by (D176 item 5): its read's title and its system, as a name the workbench takes. */
export function keptName(title: string, source: string): string {
  const flat = `${title} · ${source}`
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/[/\\]/g, '-')
    .replace(/ {2,}/g, ' ')
    .trim();
  const chars = [...flat];
  return chars.length > NAME_MAX ? chars.slice(0, NAME_MAX - 1).join('') + '…' : flat;
}
/** The names of several tables in a sentence: "a", "a och b", "a, b och c". */
const joined = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} och ${names.at(-1)}`;
const count = (n: number, one: string, other: string) => `${n.toLocaleString('sv-SE')} ${n === 1 ? one : other}`;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A JSON value with its keys in order, so the same read asked with the same input is known as the same. */
const stable = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(stable).join(',')}]`
    : isRecord(value)
      ? `{${Object.keys(value)
          .sort()
          .map(k => `${JSON.stringify(k)}:${stable(value[k])}`)
          .join(',')}}`
      : JSON.stringify(value);

/** One table of the turn's material, as the model asks it. */
interface Held {
  handle: string;
  origin?: MaterialRef['origin'];
  item: Pick<WorkbenchItem, 'ref' | 'kind' | 'name' | 'rows' | 'columns' | 'sheets'>;
  /** The answer that kept the table (D150): whom it was about, carried to an answer that computes on it. */
  about?: AboutSubject[];
  aboutMore?: true;
}
/** What the turn tells the model and the person of a table, as a line of the prompt. */
function heldLine(held: Held): string {
  const { item } = held;
  const [title, source] = item.name.split(' · ');
  const what =
    item.kind === 'file'
      ? `filen "${item.name}" som personen lämnade`
      : `tabell sparad från läsningen "${title}"${source ? ` i ${source}` : ''}`;
  const sheets = item.sheets?.length ? `, blad: ${item.sheets.join(', ')}` : '';
  return `${held.handle}: ${what}, ${count(item.rows, 'rad', 'rader')}, ${count(item.columns, 'kolumn', 'kolumner')}${sheets}`;
}

/** A read the turn may keep when its answer is too long for the model. */
export interface KeptRead {
  capability: string;
  connector: string;
  view: View | undefined;
  title: string;
  source: string;
  input: Record<string, unknown>;
  output: unknown;
  reading: unknown;
}
export interface MaterialTurn {
  persona: AuthenticatedContext;
  port: WorkbenchPort;
  holder: WorkbenchHolder;
  /** The conversation so far; the space is the first its messages name. */
  history: readonly ThreadMessage[];
  /** The space the question brings for a conversation that has none (`ConversationInput.material`). */
  asked?: string;
  /** Files handed in for this question, distinct from other uploads still waiting in this space. */
  refs?: readonly string[];
  /** Whether an earlier answer is the model's to have again: a table it kept is offered only then. */
  usable: (message: ThreadMessage) => boolean;
  /** Whether any read of the turn may be kept: without material and without one, the turn offers no tool of it. */
  keeps: boolean;
  ids: () => string;
  now: () => number;
  emit: (event: TurnEvent) => void;
  step: () => string;
  signal?: AbortSignal;
  readMs?: number;
  /** Told when the turn first computes on material, by a table it had or one it kept: its bounds are the material's. */
  onActive?: () => void;
}
/**
 * The turn's working material (D176 item 5), opened at the turn's start: what the conversation's space holds now, read
 * once and bounded (`MATERIAL_READ_MS`), the tables the model may ask named, and the files the question brings, which
 * no earlier message names. A workbench that does not answer leaves the turn to answer without it, and the model is
 * told so in one line.
 */
export async function openMaterial(turn: MaterialTurn) {
  const { persona, port, holder } = turn;
  const connector = holder.connector;
  let space = spaceOf(turn.history, turn.asked);
  let unreachable = false;
  let present: WorkbenchItem[] = [];
  if (space)
    try {
      const signal = turn.signal;
      present = (
        await bounded(turn.readMs ?? MATERIAL_READ_MS, s =>
          port.material(persona, connector, space!, signal ? AbortSignal.any([s, signal]) : s),
        )
      ).items;
    } catch {
      unreachable = true;
    }
  // Who named each item before this question: a file by the person's message it came with, a table by the answer
  // that kept it. A table an answer kept that the model may no longer have is not offered; one no message names (a
  // turn that kept it and then failed) is nobody's, and a file no message names is one this question brings.
  const named = new Map<string, ThreadMessage>();
  for (const message of turn.history) {
    const material = message.meta?.material;
    if (material && material.space === space)
      for (const item of material.items) if (!named.has(item.ref)) named.set(item.ref, message);
  }
  const held: Held[] = [];
  const brought: MaterialRef[] = [];
  const taken = new Set<string>();
  const allowed = (item: Held['item'], origin: MaterialRef['origin']) =>
    item.kind === 'file' || (!!origin && port.mayCompute(origin.connector, origin.capability));
  const hold = (item: Held['item'], origin?: MaterialRef['origin'], from?: ThreadMessage) => {
    const handle = handleOf(item.name, item.kind, taken);
    taken.add(handle);
    const access = from?.role === 'assistant' ? from.meta?.access : undefined;
    const entry: Held = {
      handle,
      item,
      origin,
      ...(access?.about?.length ? { about: access.about as AboutSubject[] } : {}),
      ...(access?.aboutMore ? { aboutMore: true as const } : {}),
    };
    held.push(entry);
    return entry;
  };
  for (const item of present) {
    const from = named.get(item.ref);
    if (from) {
      if (from.role === 'assistant' && !turn.usable(from)) continue;
      const origin = from.meta?.material?.items.find(i => i.ref === item.ref)?.origin;
      if (allowed(item, origin)) hold(item, origin, from);
    } else if (
      item.kind === 'file' &&
      (!turn.refs || turn.refs.includes(item.ref)) &&
      brought.length < WORKBENCH_ITEMS_MAX
    ) {
      hold(item);
      brought.push(materialRef(item));
    }
  }
  if (turn.refs && turn.refs.some(ref => !brought.some(item => item.ref === ref)))
    throw new InputError('Det gick inte att läsa alla bifogade filer. Kontrollera arbetsmaterialet och försök igen.');
  const offers = held.length > 0 || turn.keeps;
  let active = held.length > 0;
  const activate = () => {
    if (active) return;
    active = true;
    turn.onActive?.();
  };
  const kept: MaterialRef[] = [];
  const keptReads: Array<{ capability: string; rows: number }> = [];
  // A read kept, or being kept, by the read and its input: two calls of it in one step put it once.
  const keptKeys = new Map<string, Promise<Held | undefined>>();
  const steps: MaterialStep[] = [];
  const used = new Set<Held>();
  let inspected = 0,
    queries = 0,
    charts = 0;
  let chart: ViewRef | undefined;

  /** A step of the material by what it is: its kind and the items it is of, in the order asked. */
  const stepKey = (step: Pick<MaterialStep, 'kind' | 'items'>) => `${step.kind}:${step.items.join(',')}`;
  // The steps that failed and were not made good, by what they are, with the id each was shown under.
  const failedShown = new Map<string, string>();
  /**
   * One step the person sees, running and then done or failed, named in full words (`TurnStep.title`). The same step
   * tried again after it failed (`of`: the model mends its question and asks again) is that step running again, under
   * the id it had: the person sees one step that ended well, or one that did not, never the attempts.
   */
  const shown = (
    capability: string,
    of: Pick<MaterialStep, 'kind' | 'items'>,
    words: { running: string; done: string; failed: string },
  ) => {
    const key = stepKey(of);
    // Taken by this attempt alone: of two asked at once after a failure, the second is a step of its own.
    const again = failedShown.get(key);
    failedShown.delete(key);
    const step: Omit<TurnStep, 'status' | 'title'> = { id: again ?? turn.step(), capability, source: holder.source };
    const started = turn.now();
    const ms = () => Math.max(0, turn.now() - started);
    turn.emit({ type: 'step', step: { ...step, title: words.running, status: 'running' } });
    return {
      done: () => turn.emit({ type: 'step', step: { ...step, title: words.done, status: 'complete', ms: ms() } }),
      failed: () => {
        failedShown.set(key, step.id);
        turn.emit({ type: 'step', step: { ...step, title: words.failed, status: 'error', ms: ms() } });
      },
    };
  };
  /** Kept with the answer as it was shown: a step tried again takes the place of its attempt that failed. */
  const noted = (step: MaterialStep) => {
    const attempt = steps.findIndex(s => s.failed && stepKey(s) === stepKey(step));
    if (attempt >= 0) steps[attempt] = step;
    else if (steps.length < 20) steps.push(step);
  };
  /** The table the model named, or the words that say which names there are. */
  const resolve = (handle: unknown): Held | { problem: string } => {
    const found = typeof handle === 'string' ? held.find(h => h.handle === handle.trim()) : undefined;
    if (found) return allowed(found.item, found.origin) ? found : { problem: 'Tabellen är inte längre tillgänglig.' };
    return {
      problem: held.length
        ? `Det finns ingen tabell som heter ${JSON.stringify(typeof handle === 'string' ? handle.slice(0, 80) : '')}. Tabellerna i arbetsmaterialet heter: ${held.map(h => h.handle).join(', ')}.`
        : 'Det finns inga tabeller i arbetsmaterialet.',
    };
  };
  /** A call of the workbench that failed: its refusal in its own words for the model to mend, else that it did not answer. */
  const failure = (error: unknown) =>
    error instanceof CapabilityError && (error.code === 'invalid' || error.code === 'not-found')
      ? { problem: error.message }
      : { error: TOOL_UNANSWERED };
  const sheetOf = (input: Record<string, unknown>) =>
    typeof input.sheet === 'string' && input.sheet.trim() ? { sheet: input.sheet.trim().slice(0, 100) } : {};
  /** The table asked and those joined with it, as the workbench takes them, or the words that say what is wrong. */
  const query = (
    input: Record<string, unknown>,
    max: number,
  ): { tables: Held[]; asked: WorkbenchQueryInput } | { problem: string } => {
    const first = resolve(input.table);
    if ('problem' in first) return first;
    const sql = typeof input.sql === 'string' ? input.sql.trim() : '';
    if (!sql) return { problem: 'Skriv frågan i sql: en enda SELECT.' };
    if (sql.length > max) return { problem: `Frågan är för lång: högst ${max} tecken. Skriv den kortare.` };
    const asked = Array.isArray(input.with) ? input.with.filter(isRecord) : [];
    if (asked.length > WORKBENCH_JOINED_MAX)
      return { problem: `Högst ${WORKBENCH_JOINED_MAX} tabeller kan tas med i samma fråga.` };
    const tables = [first];
    const joins: NonNullable<WorkbenchQueryInput['with']> = [];
    for (const w of asked) {
      const other = resolve(w.table);
      if ('problem' in other) return other;
      const as = typeof w.as === 'string' && /^[a-z][a-z0-9_]{0,30}$/.test(w.as) && w.as !== 't' ? w.as : other.handle;
      tables.push(other);
      joins.push({ item: other.item.ref, ...sheetOf(w), as });
    }
    return {
      tables,
      asked: { space: space!, item: first.item.ref, ...sheetOf(input), ...(joins.length ? { with: joins } : {}), sql },
    };
  };
  const sources = (tables: readonly Held[]) => tables.flatMap(table => (table.origin ? [table.origin] : []));
  const names = (tables: readonly Held[]) => joined(tables.map(t => t.item.name));

  const tableInput = { type: 'string', description: 'Tabellens namn i arbetsmaterialet, till exempel budget_2026.' };
  const sheetInput = { type: 'string', description: 'Bladet i en Excel-fil, när filen har flera. Annars det första.' };
  const withInput = {
    type: 'array',
    maxItems: WORKBENCH_JOINED_MAX,
    description:
      'Fler tabeller att ta med i frågan, till exempel för att slå ihop dem. Var och en heter i frågan det du ger den i as, annars sitt eget namn.',
    items: {
      type: 'object',
      properties: {
        table: tableInput,
        as: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,30}$', description: 'Namnet i frågan. Aldrig t.' },
        sheet: sheetInput,
      },
      required: ['table'],
      additionalProperties: false,
    },
  };
  const tools: ClewTool[] = offers
    ? [
        {
          name: INSPECT_TOOL,
          description:
            'Titta på en tabell i arbetsmaterialet: dess kolumner med typer, några värden och de första raderna. Gör det innan du ställer den första frågan till en tabell.',
          input: {
            type: 'object',
            properties: { table: tableInput, sheet: sheetInput },
            required: ['table'],
            additionalProperties: false,
          },
          execute: async input => {
            const table = resolve(input.table);
            if ('problem' in table) return table;
            const step = shown(
              INSPECT_TOOL,
              { kind: 'inspect', items: [table.item.ref] },
              {
                running: `Tittar på ${table.item.name}`,
                done: `Tittade på ${table.item.name}`,
                failed: `Kunde inte titta på ${table.item.name}`,
              },
            );
            try {
              const inspection = await port.inspect(
                persona,
                connector,
                { space: space!, item: table.item.ref, ...sheetOf(input) },
                sources([table]),
                turn.signal,
              );
              inspected++;
              used.add(table);
              step.done();
              noted({ kind: 'inspect', items: [table.item.ref] });
              return inspectionTold(table.handle, inspection);
            } catch (error) {
              step.failed();
              noted({ kind: 'inspect', items: [table.item.ref], failed: true });
              return failure(error);
            }
          },
        },
        {
          name: QUERY_TOOL,
          description: `Räkna på arbetsmaterialet med en SQL-fråga: en enda SELECT i DuckDB:s dialekt. Tabellen du frågar heter t i frågan, och tabellerna i with heter det du ger dem i as. Skriv kolumnnamn med mellanslag, å, ä eller ö inom dubbla citattecken, till exempel "Belopp kr". Svaret till dig kortas till ${QUERY_ROWS_TOLD} rader: be om summor, antal och andra sammanställningar, inte om enskilda rader.`,
          input: {
            type: 'object',
            properties: {
              table: tableInput,
              sheet: sheetInput,
              with: withInput,
              sql: { type: 'string', maxLength: WORKBENCH_SQL_MAX, description: 'En enda SELECT.' },
            },
            required: ['table', 'sql'],
            additionalProperties: false,
          },
          execute: async input => {
            const asked = query(input, WORKBENCH_SQL_MAX);
            if ('problem' in asked) return asked;
            const refs = asked.tables.map(t => t.item.ref);
            const step = shown(
              QUERY_TOOL,
              { kind: 'query', items: refs },
              {
                running: `Räknar på ${names(asked.tables)}`,
                done: `Räknade på ${names(asked.tables)}`,
                failed: `Kunde inte räkna på ${names(asked.tables)}`,
              },
            );
            try {
              const result = await port.query(persona, connector, asked.asked, sources(asked.tables), turn.signal);
              if ('problem' in result) {
                step.failed();
                noted({ kind: 'query', items: refs, failed: true });
                return { problem: result.problem, notering: 'Rätta frågan och försök igen.' };
              }
              queries++;
              for (const t of asked.tables) used.add(t);
              step.done();
              noted({ kind: 'query', items: refs });
              return resultTold(result);
            } catch (error) {
              step.failed();
              noted({ kind: 'query', items: refs, failed: true });
              return failure(error);
            }
          },
        },
        {
          name: CHART_TOOL,
          description:
            'Rita ett diagram av arbetsmaterialet för personen. Frågan är en SQL-fråga som till clew__query: den första kolumnen blir kategorierna eller tiden, och varje följande kolumn, högst sex, en serie tal. Välj bars för staplar och lines för linjer över tid. Diagrammet visas under ditt svar; ritar du flera står det sista kvar.',
          input: {
            type: 'object',
            properties: {
              table: tableInput,
              sheet: sheetInput,
              with: withInput,
              sql: { type: 'string', maxLength: CHART_SQL_MAX, description: 'En enda SELECT.' },
              title: { type: 'string', minLength: 1, maxLength: NAME_MAX, description: 'Diagrammets rubrik.' },
              unit: { type: 'string', maxLength: 24, description: 'Enheten för talen, till exempel kr eller st.' },
              kind: { type: 'string', enum: ['bars', 'lines'], description: 'bars för staplar, lines för linjer.' },
            },
            required: ['table', 'sql', 'title', 'kind'],
            additionalProperties: false,
          },
          execute: async input => {
            const asked = query(input, CHART_SQL_MAX);
            if ('problem' in asked) return asked;
            const kind = input.kind === 'lines' ? 'lines' : 'bars';
            const read = port.chartRead(connector, kind);
            const title = typeof input.title === 'string' ? [...input.title.trim()].slice(0, NAME_MAX).join('') : '';
            if (!read) return { error: TOOL_UNANSWERED };
            if (!title) return { problem: 'Ge diagrammet en rubrik i title.' };
            const unit = typeof input.unit === 'string' && input.unit.trim() ? input.unit.trim().slice(0, 24) : '';
            const chartInput: WorkbenchChartInput = { ...asked.asked, title, ...(unit ? { unit } : {}) };
            // Drawn again from its view's input through `/api/cap`, whose body is bounded: one that would not fit there
            // is not drawn at all.
            if (new TextEncoder().encode(JSON.stringify({ input: chartInput })).byteLength > CHART_INPUT_BYTES_MAX)
              return { problem: 'Frågan är för lång för ett diagram. Skriv den kortare.' };
            const refs = asked.tables.map(t => t.item.ref);
            const step = shown(
              CHART_TOOL,
              { kind: 'chart', items: refs },
              {
                running: 'Ritar ett diagram',
                done: 'Ritade ett diagram',
                failed: 'Kunde inte rita diagrammet',
              },
            );
            try {
              const drawn = await port.chart(persona, connector, kind, chartInput, sources(asked.tables), turn.signal);
              if ('problem' in drawn) {
                step.failed();
                noted({ kind: 'chart', items: refs, failed: true });
                return { problem: drawn.problem, notering: 'Rätta frågan och försök igen.' };
              }
              charts++;
              for (const t of asked.tables) used.add(t);
              chart = { capability: read, input: chartInput, title, source: holder.source, declared: true };
              step.done();
              noted({ kind: 'chart', items: refs });
              const series = drawn.series;
              return {
                ritat: true,
                rubrik: series.title,
                kategorier: series.categories.slice(0, CHART_TOLD),
                serier: series.series.map(s => ({ namn: s.label, värden: s.values.slice(0, CHART_TOLD) })),
                notering: `Diagrammet visas för personen under ditt svar${series.categories.length > CHART_TOLD ? `; det har ${series.categories.length} kategorier och bara de ${CHART_TOLD} första lämnas till dig` : ''}. Säg med några ord vad det visar, utan att upprepa alla siffror.`,
              };
            } catch (error) {
              step.failed();
              noted({ kind: 'chart', items: refs, failed: true });
              return failure(error);
            }
          },
        },
      ]
    : [];

  return {
    tools,
    /** The tools the model has now: the three once there is material to ask, none before. */
    stepOwn: (): string[] => (active ? [...MATERIAL_TOOLS] : []),
    active: () => active,
    /** Refs of the tables and files named in the prompt, before any read of this turn. */
    promptRefs: () => held.map(h => h.item.ref),
    /** What the prompt says of the material: one line per table, and whether the space could not be read. */
    prompt: (): { lines: string[]; tools: boolean; unreachable?: true } | undefined =>
      offers || unreachable
        ? { lines: held.map(heldLine), tools: offers, ...(unreachable ? { unreachable: true as const } : {}) }
        : undefined,
    /**
     * A read too long for the model, kept as a table (D176 item 5): a read the administrator lets be computed on, with
     * a `table` or a `list` view whose answer the model would get only the first rows of, put in the conversation's
     * space (made now when it has none) under its title and system, and the model told the table's name. The same read
     * with the same input is kept once in a turn. Anything that fails leaves the reading as it was.
     */
    async keep(read: KeptRead): Promise<unknown> {
      const reading = read.reading;
      if (!isRecord(reading) || typeof reading['utelämnade'] !== 'number') return reading;
      if (!read.view || (read.view.kind !== 'table' && read.view.kind !== 'list') || readsSummary(read.view))
        return reading;
      if (!port.mayCompute(read.connector, read.capability)) return reading;
      const key = `${read.capability}\n${stable(read.input)}`;
      const before = keptKeys.get(key);
      if (before) {
        const entry = await before;
        return entry ? keptReading(reading, entry, false) : reading;
      }
      const table = tableOf(read.view, read.output);
      if (!table?.rows.length) return reading;
      const lines = tableLines(table.rows);
      if (!lines.rows) return reading;
      // The conversation's space, made here when it has none: before the put, so two reads kept in one step share it.
      space ??= turn.ids();
      if (!isSpace(space)) return reading;
      const origin = { connector: read.connector, capability: read.capability };
      const putting = port
        .put(
          persona,
          connector,
          {
            space,
            kind: 'table',
            name: keptName(read.title, read.source),
            mediaType: WORKBENCH_TABLE_MEDIA,
            bytes: lines.bytes,
          },
          origin,
          turn.signal,
        )
        .then(
          item => hold(item, origin),
          () => undefined,
        );
      keptKeys.set(key, putting);
      const entry = await putting;
      if (!entry) return reading;
      const item = entry.item;
      kept.push({ ...materialRef(item), origin: entry.origin });
      keptReads.push({ capability: read.capability, rows: item.rows });
      noted({ kind: 'keep', items: [item.ref] });
      const step = { id: turn.step(), capability: KEEP_STEP, source: read.source };
      turn.emit({
        type: 'step',
        step: {
          ...step,
          title: `Sparade ${read.title} från ${read.source} som arbetsmaterial (${count(item.rows, 'rad', 'rader')})`,
          status: 'complete',
          ms: 0,
        },
      });
      activate();
      return keptReading(reading, entry, !!table.cut || !!lines.cut || item.rows < table.total, table.total);
    },
    /** The files the question brought, for the person's message (`MessageMeta.material`). */
    brought: (): MessageMaterial | undefined => (space && brought.length ? { space, items: brought } : undefined),
    /** The tables the turn kept, for the answer (`MessageMeta.material`). */
    kept: (): MessageMaterial | undefined => (space && kept.length ? { space, items: kept.slice(0, 20) } : undefined),
    steps: () => steps,
    /** The chart the turn drew last, which stands under the answer as its view; none when nothing was drawn. */
    chart: () => chart,
    /** Whether the turn asked the material at all: its answer was then written from the workbench too. */
    asked: () => inspected + queries + charts > 0,
    /** Whom the answers that kept the tables the turn computed on were about (D150). */
    about: () => ({
      about: [...used].flatMap(h => h.about ?? []),
      more: [...used].some(h => h.aboutMore),
    }),
    /** The audit row's part (D176 item 5): how many, never which, never a name, a query or a value. */
    audit: () => {
      const parts = {
        ...(brought.length ? { files: brought.length } : {}),
        ...(keptReads.length ? { kept: keptReads } : {}),
        ...(inspected ? { inspected } : {}),
        ...(queries ? { queries } : {}),
        ...(charts ? { charts } : {}),
      };
      return Object.keys(parts).length ? parts : undefined;
    },
  };
}
export type MaterialSession = Awaited<ReturnType<typeof openMaterial>>;

/** A reading whose rows were kept as a table: the rows the model was given stand, and it is told what to ask instead. */
function keptReading(reading: Record<string, unknown>, held: Held, cut: boolean, total?: number) {
  const { notering: _cut, ...rest } = reading;
  const rows = held.item.rows;
  return {
    ...rest,
    notering: `Svaret är för långt för dig. Alla ${cut && total !== undefined ? `${count(rows, 'rad', 'rader')} av ${total.toLocaleString('sv-SE')}` : count(rows, 'rad', 'rader')} finns i arbetsmaterialet som tabellen ${held.handle}. Räkna på dem med clew__inspect och clew__query, inte på raderna här.`,
  };
}
/** A cell as the model is given it: a long text cut. */
const cellTold = (cell: unknown) =>
  typeof cell === 'string' && cell.length > CELL_TOLD ? cell.slice(0, CELL_TOLD - 1) + '…' : cell;
/**
 * A query's answer as the model is given it, in `QUERY_CHARS_TOLD` characters at most as JSON: its columns and at most
 * `QUERY_ROWS_TOLD` rows, how many there were, and when they are cut, that they are and what to ask instead. When the
 * column names do not fit even without a row, no name and no row is given: only how many columns and rows there were,
 * and to ask for fewer columns.
 */
export function resultTold(result: Extract<WorkbenchResult, { columns: unknown }>) {
  const total = result.rows.length;
  const rows = result.rows.map(r => r.map(cellTold));
  const make = (n: number) => {
    const cut = n < total || !!result.truncated;
    return {
      kolumner: result.columns,
      rader: rows.slice(0, n),
      antal: total,
      ...(cut
        ? {
            notering: `${result.truncated ? `Frågan gav fler än ${total} rader. ` : ''}${n < total ? `Bara de ${n} första av ${total} raderna lämnas till dig. ` : ''}Be om en sammanställning, till exempel summor eller antal per grupp, i stället för enskilda rader.`,
          }
        : {}),
    };
  };
  const fits = (n: number) => JSON.stringify(make(n)).length <= QUERY_CHARS_TOLD;
  let lo = 0,
    hi = Math.min(total, QUERY_ROWS_TOLD);
  // Whole first: rows shorter than the note a cut adds can fit where the answer without them does not.
  if (fits(hi)) return make(hi);
  if (!fits(0))
    return {
      antal: total,
      notering: `Svaret har för många eller för långa kolumnnamn för att lämnas till dig: ${count(result.columns.length, 'kolumn', 'kolumner')} och ${result.truncated ? 'fler än ' : ''}${count(total, 'rad', 'rader')}. Välj färre kolumner i frågan, eller ge dem kortare namn med as.`,
    };
  // Every answer without all its rows carries the note, so the length grows with the rows: the most that fit.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return make(lo);
}
/**
 * A table's inspection as the model is given it, in `INSPECTION_CHARS_TOLD` characters at most: whole when it fits,
 * else without each column's examples and values, then with fewer sample rows, then with the columns that fit.
 */
export function inspectionTold(handle: string, inspection: WorkbenchInspection) {
  const make = (columns: WorkbenchInspection['columns'], sample: WorkbenchInspection['sample'], left?: number) => ({
    tabell: handle,
    ...(inspection.sheet ? { blad: inspection.sheet } : {}),
    rader: inspection.rows,
    ...(inspection.rejected ? { olästaRader: inspection.rejected } : {}),
    kolumner: columns,
    exempel: sample.map(r => r.map(cellTold)),
    ...(left ? { notering: `Tabellen har ${count(left, 'kolumn', 'kolumner')} till som inte får plats här.` } : {}),
  });
  const fits = (value: unknown) => JSON.stringify(value).length <= INSPECTION_CHARS_TOLD;
  const whole = make(inspection.columns, inspection.sample);
  if (fits(whole)) return whole;
  const lean = inspection.columns.map(({ values: _values, examples: _examples, ...rest }) => rest);
  for (let n = inspection.sample.length; n >= 0; n--) {
    const tried = make(lean, inspection.sample.slice(0, n));
    if (fits(tried)) return tried;
  }
  let shown = lean.length;
  while (shown > 0 && !fits(make(lean.slice(0, shown), [], lean.length - shown))) shown--;
  return make(lean.slice(0, shown), [], lean.length - shown);
}
