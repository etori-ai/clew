import type { StandaloneAction } from '@clew/contracts';
import { ACTIONS_NOTE, foundAction } from './actions';
import { sourceLine, toolId } from './context';
import { toToolName, type ClewTool, type ToolSchemaInfo } from './model';
import { same, tokens } from './router';

/**
 * The catalogue as a model reaches it (D176 item 4). However many reads and tools an installation has, a step of a
 * turn carries a bounded list of tool definitions: Clew's own reads and what stands open first, the rest as an index in
 * the prompt, found with `clew.find` and offered in the step after. A tool of the tools profile is never a model tool:
 * it is found as data, by its name and description, its form may be filled in (`clew.prepare`, `tools.ts`), and it is
 * started by the person. An action that stands by itself (D176 item 3) is found the same way, as data, and prepared
 * with `clew.prepare` (`actions.ts`); its execute is never a model tool. Pure: no I/O, no clock.
 */

/** The most tool definitions one step of a turn carries; a person with fewer is handed them all, as before. */
export const TOOL_BUDGET = 25;
/**
 * The most reads the searches of one step offer the steps after it, together; a search in a later step replaces them.
 * With it the budget holds whatever the model searches: the step's reads, its own tools, the search and these.
 */
export const FOUND_MAX = 5;
export const FIND_TOOL = 'clew.find';
/** A read of the person's as the catalogue holds it: what `Registry.tools` answers, with whose it is. */
export type CatalogueRead = ToolSchemaInfo & { connector?: string; own?: true };
/** A tool of the tools profile the person may run, as a model is told of it (`Registry.toolsForModel`). */
export interface CatalogueTool {
  connector: string;
  source: string;
  ref: string;
  name: string;
  description?: string;
}
/** A partial answer still has usable matches, but absence from it is inconclusive. */
export interface CatalogueListing {
  tools: readonly CatalogueTool[];
  complete: boolean;
}
/** A turn's reads, split: the ones every step carries, and the ones that stand in the index until they are found. */
export interface ToolPlan {
  active: CatalogueRead[];
  indexed: CatalogueRead[];
}

/**
 * Which of a person's reads a turn starts with. Under the budget, all of them, and nothing is indexed. Over it: the
 * reads of what stands open first (`open`, by capability), then Clew's own, in the registry's order, for as many as the
 * budget has room for beside the turn's own tools, the search and what a search may add; every other read is indexed.
 */
export function planTools(
  reads: readonly CatalogueRead[],
  options: { own: number; searching?: boolean; open?: readonly string[]; budget?: number },
): ToolPlan {
  const budget = options.budget ?? TOOL_BUDGET;
  // `searching`: the search stands among the turn's tools whatever the reads are (a system gives the person tools).
  if (reads.length + options.own + (options.searching ? 1 : 0) <= budget) return { active: [...reads], indexed: [] };
  const room = Math.max(0, budget - options.own - 1 - FOUND_MAX);
  const open = new Set(options.open ?? []);
  const first = [...reads.filter(r => open.has(r.name)), ...reads.filter(r => r.own && !open.has(r.name))].slice(
    0,
    room,
  );
  const kept = new Set(first.map(r => r.name));
  return { active: reads.filter(r => kept.has(r.name)), indexed: reads.filter(r => !kept.has(r.name)) };
}

/** How many tool definitions a step carries and how many characters they are: what a provider is sent of them. */
export function toolSize(reads: readonly ToolSchemaInfo[], own: readonly ClewTool[] = []) {
  const chars = [
    ...reads.map(
      r => `${toToolName(r.name)}${r.title}. ${r.description} Källa: ${r.source}.${JSON.stringify(r.input)}`,
    ),
    ...own.map(t => `${toToolName(t.name)}${t.description}${JSON.stringify(t.input)}`),
  ].reduce((sum, text) => sum + text.length, 0);
  return { tools: reads.length + own.length, chars };
}

/** The longest index line the prompt carries; a system with more reads than fit says how many more it has. */
const INDEX_LINE_MAX = 600;
/** One index line per system: its titles, as many as fit, and how many more it has. */
function titledLines(entries: ReadonlyArray<{ source: string; title: string }>, what: string): string[] {
  const bySource = new Map<string, string[]>();
  for (const r of entries) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r.title]);
  return [...bySource].map(([source, titles]) => {
    let said = '';
    let count = 0;
    for (const title of titles) {
      const next = said ? `${said}; ${title}` : title;
      if (next.length > INDEX_LINE_MAX) break;
      said = next;
      count += 1;
    }
    const more = titles.length - count;
    return sourceLine(`${source}, ${what}: ${said}${more > 0 ? ` och ${more} till` : ''}`, INDEX_LINE_MAX + 200);
  });
}
/**
 * The indexed reads as the prompt lists them: one line per system, with the titles of its reads, so the model knows what
 * there is to search for. Titles only: what a read answers is in its description, which the search reads. A system that
 * gives the person tools to run (`toolSources`, by its label) is one line that says so: its tools are listed by the
 * search, when it is asked, and never before. The actions that stand by themselves which the assistant may prepare
 * (`actions`, D176 item 3) are one line per system with their titles, known without asking anyone.
 */
export function indexLines(
  indexed: readonly CatalogueRead[],
  toolSources: readonly string[] = [],
  actions: readonly StandaloneAction[] = [],
): string[] {
  return [
    ...titledLines(indexed, 'uppgifter att läsa'),
    ...[...new Set(toolSources)].map(source => sourceLine(`${source}: verktyg som personen startar själv`, 300)),
    ...titledLines(actions, 'åtgärder som du kan förbereda åt personen'),
  ];
}

type Scored<T> = { entry: T; score: number };
/** Score one entry's words against the question's: its name counts most, then its system, then what it is for. */
function score(words: readonly string[], fields: { name: string; source: string; description?: string; id?: string }) {
  const name = tokens(fields.name),
    source = tokens(fields.source),
    description = tokens(fields.description ?? ''),
    id = tokens((fields.id ?? '').replace(/[._:]/g, ' '));
  return words.reduce(
    (sum, w) =>
      sum +
      (name.some(x => same(x, w))
        ? 3
        : source.some(x => same(x, w)) || id.some(x => same(x, w))
          ? 2
          : description.some(x => same(x, w))
            ? 1
            : 0),
    0,
  );
}
const best = <T>(scored: Scored<T>[], count: number) =>
  scored
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(s => s.entry);
/**
 * Search the catalogue for what a question needs, by words: the indexed reads and the tools the person may run, the
 * best `FOUND_MAX` of each. Lexical on purpose (D176 item 4): it follows what the registry gave the person, needs no
 * model of its own and works the same with any model.
 */
export function findInCatalogue(
  query: string,
  catalogue: { reads: readonly CatalogueRead[]; tools?: readonly CatalogueTool[] },
): { reads: CatalogueRead[]; tools: CatalogueTool[] } {
  const words = tokens(query);
  if (!words.length) return { reads: [], tools: [] };
  return {
    reads: best(
      catalogue.reads.map(entry => ({
        entry,
        score: score(words, {
          name: entry.title,
          source: entry.source,
          description: entry.description,
          id: entry.name,
        }),
      })),
      FOUND_MAX,
    ),
    tools: best(
      (catalogue.tools ?? []).map(entry => ({
        entry,
        score: score(words, {
          name: entry.name,
          source: entry.source,
          ...(entry.description ? { description: entry.description } : {}),
        }),
      })),
      FOUND_MAX,
    ),
  };
}
/**
 * Search the actions that stand by themselves the assistant may prepare (D176 item 3) by the same words: by title, then
 * system and capability, then what it does, the best `FOUND_MAX`.
 */
export function findActions(query: string, actions: readonly StandaloneAction[]): StandaloneAction[] {
  const words = tokens(query);
  if (!words.length) return [];
  return best(
    actions.map(entry => ({
      entry,
      score: score(words, {
        name: entry.title,
        source: entry.source,
        description: entry.description,
        id: entry.capability,
      }),
    })),
    FOUND_MAX,
  );
}

const said = (text: string, max = 300) => sourceLine(text, max);
/** What the model is told of the tools a search found: it never starts one; it may fill in its form when it can. */
const TOOLS_NOTE = 'Ett verktyg startar du aldrig: säg vilket som passar och att personen startar det själv.';
const PARTIAL_NOTE =
  'Listan över verktyg är ofullständig. Säg att du inte kunde kontrollera alla system. Ett verktyg som saknas här kan ändå finnas.';
const PREPARE_NOTE =
  'Ett verktyg startar du aldrig. Säg vilket som passar; vill personen ha det gjort, fyll i dess formulär med clew__prepare och verktygets id, så startar personen det själv. Skriv aldrig id:t i svaret.';
/**
 * `clew.find`: the model's way to the part of the catalogue it was not handed. It answers the reads that match, which
 * `activeReads` then offers as tools in the step after (the search itself reads nothing), and the tools of the tools profile
 * that match, as data: each by its id (`toolId`, its connector and the source's key for it), its name, its system and
 * what it is for. The model says which one fits and never starts it (D176 item 3); with `prepares`, the turn offers
 * `clew.prepare`, and the model is told it may fill in the tool's form by its id. The actions that stand by themselves
 * the assistant may prepare (`actions`, D176 item 3) that match are answered the same way, each by its id and with what
 * it asks (`foundAction`), and the model is told to prepare one with `clew.prepare` and never to send it. What it
 * answers is what other systems wrote, bounded and on one line each; the id is Clew's to take back, and the model is
 * told never to write it.
 */
export function findTool(catalogue: {
  reads: readonly CatalogueRead[];
  tools?: () => Promise<CatalogueListing>;
  /** The listing behind each tool actually shown to the model, for the answer's basis. */
  listed?: (connector: string) => void;
  prepares?: boolean;
  actions?: readonly StandaloneAction[];
}): ClewTool & { activeReads: () => string[] } {
  // Every search in one step shares these slots. A later step replaces the selection only on a match.
  const active = new Set<string>();
  let step: number | undefined;
  return {
    name: FIND_TOOL,
    activeReads: () => [...active],
    description:
      'Sök bland det personen har tillgång till men som inte finns bland dina verktyg: uppgifter att läsa i fler ' +
      'system, verktyg som personen själv startar' +
      (catalogue.actions?.length ? ' och åtgärder som du kan förbereda åt personen' : '') +
      '. Det som finns står per system under "Mer som går att hämta". ' +
      'Skriv det du letar efter med några ord. Läsningar som passar blir verktyg du kan anropa i nästa steg.',
    input: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 2, maxLength: 200, description: 'Det du letar efter, med några ord.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    execute: async (input, call) => {
      // The sources' tools are listed when a search asks for them, as the person, and never to start a turn.
      const { tools, complete } = catalogue.tools ? await catalogue.tools() : { tools: [], complete: true };
      const query = typeof input.query === 'string' ? input.query : '';
      const hits = {
        ...findInCatalogue(query, { reads: catalogue.reads, tools }),
        actions: findActions(query, catalogue.actions ?? []),
      };
      if (!hits.reads.length && !hits.tools.length && !hits.actions.length) {
        if (!complete) return { hittade: 0, ofullständig: true, note: PARTIAL_NOTE };
        return { hittade: 0, note: 'Inget passade. Pröva andra ord en gång, eller säg att uppgiften inte finns här.' };
      }
      if (hits.reads.length && (call?.step === undefined || call.step !== step)) {
        active.clear();
        step = call?.step;
      }
      // Only promise a read that actually fits. A repeated match costs no extra slot.
      const offered = hits.reads.filter(read => {
        if (active.has(read.name)) return true;
        if (active.size >= FOUND_MAX) return false;
        active.add(read.name);
        return true;
      });
      for (const tool of hits.tools) catalogue.listed?.(tool.connector);
      return {
        ...(!complete ? { ofullständig: true } : {}),
        ...(offered.length
          ? {
              läsningar: offered.map(r => ({
                verktyg: toToolName(r.name),
                namn: said(r.title),
                system: said(r.source),
                svarar: said(r.description),
              })),
            }
          : {}),
        ...(hits.tools.length
          ? {
              verktyg: hits.tools.map(t => ({
                id: toolId(t.connector, t.ref),
                namn: said(t.name),
                system: said(t.source),
                ...(t.description ? { gör: said(t.description) } : {}),
              })),
            }
          : {}),
        ...(hits.actions.length ? { åtgärder: hits.actions.map(foundAction) } : {}),
        note: [
          ...(!complete ? [PARTIAL_NOTE] : []),
          ...(offered.length ? ['Läsningarna är nu dina verktyg: anropa den som passar.'] : []),
          ...(offered.length < hits.reads.length
            ? ['Alla träffar ryms inte i nästa steg. Sök igen i ett senare steg om du behöver fler läsningar.']
            : []),
          ...(hits.tools.length ? [catalogue.prepares ? PREPARE_NOTE : TOOLS_NOTE] : []),
          ...(hits.actions.length ? [ACTIONS_NOTE] : []),
        ].join(' '),
      };
    },
  };
}
