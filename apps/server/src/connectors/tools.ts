import type { AuthenticatedContext } from '@clew/contracts';
import { audiencedActorOf, CapabilityError, type Connector, type Registry, type RunContext } from '@clew/connectors';
import type { CatalogueTool, EntranceCatalogue } from '../modules/entrances/ports';
import type { ToolSources } from '../modules/tools/ports';

/**
 * The tools module's sources over a connector registry (D179): each of the registry's tools entry points called as the
 * person, with their live authority read before and after (`authorize`) and their own token for a connector that
 * delegates (`delegate`, D175 item 3: the person's own token decides in the source what they may list and run). Never
 * `caller` or `forModel`: these are a person's own calls, and the registry refuses any other. A factory over the
 * registry it is handed, so the unit suites bind it to one of their own and `composition/tools.ts` to the server's.
 */
const asPerson = (persona: AuthenticatedContext, signal?: AbortSignal): RunContext => ({
  authorize: () => persona.authorize(),
  ...(persona.delegate ? { delegate: persona.delegate } : {}),
  ...(signal ? { signal } : {}),
});
export function registryToolSources(
  registry: Pick<
    Registry,
    | 'toolsListed'
    | 'toolDeclaration'
    | 'startTool'
    | 'toolState'
    | 'toolResult'
    | 'toolDocument'
    | 'releaseTool'
    | 'connector'
  >,
): ToolSources {
  return {
    listed: persona => registry.toolsListed(audiencedActorOf(persona), asPerson(persona)),
    declaration: (persona, connector, tool) =>
      registry.toolDeclaration(audiencedActorOf(persona), connector, tool, asPerson(persona)),
    source: connector => registry.connector(connector)?.source,
    start: (persona, connector, start) =>
      registry.startTool(audiencedActorOf(persona), connector, start, asPerson(persona)),
    state: (persona, connector, run) =>
      registry.toolState(audiencedActorOf(persona), connector, run, asPerson(persona)),
    result: (persona, connector, request) =>
      registry.toolResult(audiencedActorOf(persona), connector, request, asPerson(persona)),
    document: (persona, connector, request, signal) =>
      registry.toolDocument(audiencedActorOf(persona), connector, request, asPerson(persona, signal)),
    release: (persona, connector, run) =>
      registry.releaseTool(audiencedActorOf(persona), connector, run, asPerson(persona)),
  };
}

/** How long a reader's page waits for the declarations of its tools, together: the budget of a listing (D179 item 2). */
export const TOOL_DESCRIBE_MS = 4000;
/** A connector's id and a tool's ref out of `<connector>:<ref>`; the connector's id holds no `:`. */
const splitTool = (id: string) => {
  const at = id.indexOf(':');
  return at > 0 ? { connector: id.slice(0, at), tool: id.slice(at + 1) } : undefined;
};
/**
 * The tools of an audience entrance over a connector registry (D178, D179): what an editor is offered, from the sources'
 * listing for them (`Registry.toolsListed`), and which placed tools a reader may run, each checked by its declaration as
 * the reader (`Registry.toolDeclaration`), never looked for in a listing (D179 item 2). `not-found`, `denied` and
 * `invalid` say the person may not run a tool; a source that failed, answered out of shape or did not answer within
 * `TOOL_DESCRIBE_MS` makes the answer not complete, so it is not kept, and its tool is said to be `silent`. A failed live authority check is the caller's and
 * is thrown. Each call carries the person's live authority and their own token (D175 item 3).
 */
export function registryEntranceTools(
  registry: Pick<Registry, 'toolsListed' | 'toolDeclaration' | 'toolDeclarationSource' | 'refreshGovernance'>,
  budgetMs = TOOL_DESCRIBE_MS,
): Required<Pick<EntranceCatalogue, 'tools' | 'placedTools' | 'toolSource'>> {
  return {
    toolSource(persona, id) {
      const ref = splitTool(id);
      return ref && registry.toolDeclarationSource(audiencedActorOf(persona), ref.connector);
    },
    async tools(persona) {
      const listed = await registry.toolsListed(audiencedActorOf(persona), asPerson(persona));
      return {
        tools: listed.tools.map(t => ({
          id: `${t.connector}:${t.ref}`,
          connector: t.connector,
          tool: t.ref,
          name: t.name,
          ...(t.description ? { description: t.description } : {}),
          model: t.model,
          kept: t.kept,
          personal: t.personal,
          source: t.source,
        })),
        complete: listed.complete,
      };
    },
    async placedTools(persona, ids) {
      const actor = audiencedActorOf(persona);
      let authorityFailed: { error: unknown } | undefined;
      const context: RunContext = {
        ...asPerson(persona, AbortSignal.timeout(budgetMs)),
        authorize: async () => {
          try {
            return await persona.authorize();
          } catch (error) {
            authorityFailed ??= { error };
            throw error;
          }
        },
      };
      let complete = true;
      const unanswered: string[] = [];
      const answers = await Promise.all(
        ids.map(async (id): Promise<{ holder: Connector; tool: CatalogueTool } | undefined> => {
          const ref = splitTool(id);
          if (!ref) return undefined;
          try {
            // The registry refuses a connector that gives the person no tools as one nobody registered (`not-found`).
            const declaration = await registry.toolDeclaration(actor, ref.connector, ref.tool, context);
            const holder = registry.toolDeclarationSource(actor, ref.connector);
            if (!holder) {
              complete = false;
              return undefined;
            }
            return {
              holder,
              tool: {
                id,
                connector: ref.connector,
                tool: ref.tool,
                name: declaration.name,
                ...(declaration.description ? { description: declaration.description } : {}),
                model: declaration.model,
                kept: declaration.kept,
                source: holder.source,
              },
            };
          } catch (error) {
            const code = error instanceof CapabilityError ? error.code : undefined;
            if (code !== 'not-found' && code !== 'denied' && code !== 'invalid') {
              complete = false;
              unanswered.push(id);
            }
            return undefined;
          }
        }),
      );
      if (authorityFailed) throw authorityFailed.error;
      // An earlier source can be revoked or replaced while another is still answering.
      await registry.refreshGovernance();
      await persona.authorize();
      const tools: CatalogueTool[] = [];
      for (const answer of answers) {
        if (!answer) continue;
        if (registry.toolDeclarationSource(actor, answer.tool.connector) === answer.holder) tools.push(answer.tool);
        else complete = false;
      }
      // A tool whose source did not answer is named by its system only where the person may have tools from it now,
      // by the governance as it stands (D23): of any other system nothing is said.
      const silent = unanswered.flatMap(id => {
        const source = registry.toolDeclarationSource(actor, splitTool(id)!.connector)?.source;
        return source ? [{ id, source }] : [];
      });
      return { tools, complete, ...(silent.length ? { silent } : {}) };
    },
  };
}
