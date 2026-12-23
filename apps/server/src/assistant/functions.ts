import type { AuthenticatedContext } from '@clew/contracts';
import { audiencedActorOf, CapabilityError, type Registry } from '@clew/connectors';
import { capabilityRunner } from '../connectors/run';
import { managedPeople } from './people';
import type { AssistantDeps, TableSource, WorkbenchPort } from './ports';

/** What the `people` port is built from: the people module's reach and the user name a read takes. */
export interface PeopleSource<P extends { id: string; name: string }> {
  /** The asker's units and their people (`staffUsecases(...).reach`, Personal's list, D115). */
  reach: (persona: AuthenticatedContext) => Promise<{
    managed: ReadonlyArray<{ unitLabel: string; people: readonly P[] }>;
  }>;
  /** The user name a read about a person takes (the entities module's `personKey`), undefined for someone who cannot be asked about (D97). */
  userNameOf: (person: P) => string | undefined;
}

/** The registry's workbench entry points (D176 item 5), as `workbenchPort` binds them. */
export type WorkbenchRegistry = Pick<
  Registry,
  | 'workbenchFor'
  | 'putMaterial'
  | 'material'
  | 'inspectMaterial'
  | 'queryMaterial'
  | 'chartMaterial'
  | 'releaseMaterial'
  | 'mayCompute'
  | 'connector'
  | 'list'
  | 'visible'
>;
/**
 * The workbench port (D176 item 5) over the registry: every call as the person, with their live authority read before
 * and after it and their own token for the source, and a signal that ends a call out of time; what the model asks
 * (`inspect`, `query`, `chart`) as the assistant's call for a model (D122). The read a chart is drawn again by is the
 * profile's `bars` or `lines`, named by the connector's manifest.
 */
export function workbenchPort(registry: WorkbenchRegistry): WorkbenchPort {
  const context = (persona: AuthenticatedContext, signal?: AbortSignal, sources: readonly TableSource[] = []) => ({
    // The registry refreshes its rules before each authorization, both on dispatch and on the way back.
    authorize: async () => {
      const current = await persona.authorize();
      if (sources.some(source => !registry.mayCompute(source.connector, source.capability)))
        throw new CapabilityError('Tabellen är inte längre tillgänglig.', 'denied');
      return current;
    },
    delegate: persona.delegate,
    ...(signal ? { signal } : {}),
  });
  // What the model asks of the material: the assistant's call, for a model (D122).
  const forModel = (persona: AuthenticatedContext, sources: readonly TableSource[], signal?: AbortSignal) => ({
    ...context(persona, signal, sources),
    caller: 'assistant' as const,
    forModel: true,
  });
  return {
    holder: persona => registry.workbenchFor(audiencedActorOf(persona)),
    put: (persona, connector, put, source, signal) =>
      registry.putMaterial(audiencedActorOf(persona), connector, put, context(persona, signal, source ? [source] : [])),
    material: (persona, connector, space, signal) =>
      registry.material(audiencedActorOf(persona), connector, space, context(persona, signal)),
    inspect: (persona, connector, input, sources, signal) =>
      registry.inspectMaterial(audiencedActorOf(persona), connector, input, forModel(persona, sources, signal)),
    query: (persona, connector, input, sources, signal) =>
      registry.queryMaterial(audiencedActorOf(persona), connector, input, forModel(persona, sources, signal)),
    chart: (persona, connector, kind, input, sources, signal) =>
      registry.chartMaterial(audiencedActorOf(persona), connector, kind, input, forModel(persona, sources, signal)),
    release: (persona, connector, release) =>
      registry.releaseMaterial(audiencedActorOf(persona), connector, release, context(persona)),
    releasable: persona => {
      const actor = audiencedActorOf(persona);
      return registry
        .list()
        .filter(c => !!registry.connector(c.id)?.workbench && registry.visible(actor, c.id))
        .map(c => c.id)
        .sort()[0];
    },
    mayCompute: (connector, capability) => registry.mayCompute(connector, capability),
    chartRead: (connector, kind) => registry.connector(connector)?.workbench?.[kind],
  };
}
/**
 * The assistant's function ports as the server binds them (AM-13 of the 2026-11-23 assistant review): `run` and
 * `handover` through the connector registry as the person, with their live authority and their own token for a source;
 * `people` from the people module's reach, each person by Clew's key and the user name a read takes (`managedPeople`);
 * `start` as the threads' `startCard`, handed through. Composition builds the ports here over the live registry and
 * stores, and the unit suite over the memory adapters (`tests/unit/assistant-ports.test.ts`), so a test world binds what
 * the server binds and the contract holds the binding itself.
 */
export function assistantFunctions<P extends { id: string; name: string }>(sources: {
  registry: Pick<Registry, 'find' | 'run' | 'assistantsFor' | 'ask'> &
    Partial<Pick<Registry, 'toolSources' | 'toolsForModel' | 'toolFormForModel'>> &
    Partial<WorkbenchRegistry>;
  people?: PeopleSource<P>;
  start?: AssistantDeps['start'];
}): Pick<AssistantDeps, 'run' | 'handover' | 'people' | 'start' | 'catalogue' | 'workbench'> {
  const { registry, people, start } = sources;
  const toolSources = registry.toolSources?.bind(registry),
    toolsForModel = registry.toolsForModel?.bind(registry),
    toolFormForModel = registry.toolFormForModel?.bind(registry);
  return {
    run: capabilityRunner(registry),
    // The assistants of other systems (the assistants profile): listed and asked through the registry as the person,
    // with their live authority and their own token for the source, so the registry's checks hold on every question.
    handover: {
      list: (persona, audience) =>
        registry.assistantsFor(audiencedActorOf(persona), {
          ...(audience === 'model' ? { forModel: true } : {}),
          authorize: () => persona.authorize(),
          delegate: persona.delegate,
        }),
      ask: (persona, assistant, ask, route, signal) =>
        registry.ask(audiencedActorOf(persona), assistant, ask, {
          ...(route === 'consult' ? { forModel: true } : {}),
          authorize: () => persona.authorize(),
          delegate: persona.delegate,
          ...(signal ? { signal } : {}),
        }),
    },
    // The people the asker manages (D115): Personal's list, read on every turn, by Clew's key (D122) and the user name a
    // read takes (D117); only people who can be asked about (D97).
    ...(people
      ? { people: async persona => managedPeople((await people.reach(persona)).managed, people.userNameOf) }
      : {}),
    ...(start ? { start } : {}),
    // The tools of the tools profile as the assistant reaches them (D176 items 3 and 4): the systems that give the
    // person tools and are open to the assistant, by the governance alone; and their listing for the model, asked as
    // the person when the catalogue is searched. Both by the registry's one rule of which tools a model may know of
    // (`toolsOpenToModel`), so a system the index names is one a search asks. A source that does not answer in time
    // contributes no rows and leaves the listing incomplete. One tool's form for a prepared start (D176 item 3),
    // asked as the person for a model when it chooses the tool, follows the same rule and its `describe` read's own
    // switch (`toolFormForModel`).
    ...(toolSources && toolsForModel && toolFormForModel
      ? {
          catalogue: {
            sources: persona => toolSources(audiencedActorOf(persona), { forModel: true }).map(s => s.source),
            tools: (persona, signal) =>
              toolsForModel(audiencedActorOf(persona), {
                authorize: () => persona.authorize(),
                delegate: persona.delegate,
                ...(signal ? { signal } : {}),
              }),
            form: (persona, tool, signal) =>
              toolFormForModel(audiencedActorOf(persona), tool.connector, tool.ref, {
                authorize: () => persona.authorize(),
                delegate: persona.delegate,
                ...(signal ? { signal } : {}),
              }),
          },
        }
      : {}),
    // The person's workbench (D176 item 5): a file they hand the assistant, and a read too long for a model kept as a
    // table, computed on as the person.
    ...(hasWorkbench(registry) ? { workbench: workbenchPort(registry) } : {}),
  };
}
const hasWorkbench = (registry: Partial<WorkbenchRegistry>): registry is WorkbenchRegistry =>
  typeof registry.workbenchFor === 'function' &&
  typeof registry.putMaterial === 'function' &&
  typeof registry.connector === 'function';
