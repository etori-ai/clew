import type { AuthenticatedContext } from '@clew/contracts';
import { audiencedActorOf, type Registry } from '@clew/connectors';
import { capabilityRunner } from '../connectors/run';
import { managedPeople } from './people';
import type { AssistantDeps } from './ports';

/** What the `people` port is built from: the people module's reach and the user name a read takes. */
export interface PeopleSource<P extends { id: string; name: string }> {
  /** The asker's units and their people (`staffUsecases(...).reach`, Personal's list, D115). */
  reach: (persona: AuthenticatedContext) => Promise<{
    managed: ReadonlyArray<{ unitLabel: string; people: readonly P[] }>;
  }>;
  /** The user name a read about a person takes (the entities module's `personKey`), undefined for someone who cannot be asked about (D97). */
  userNameOf: (person: P) => string | undefined;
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
    Partial<Pick<Registry, 'toolSources' | 'toolsForModel' | 'toolFormForModel'>>;
  people?: PeopleSource<P>;
  start?: AssistantDeps['start'];
}): Pick<AssistantDeps, 'run' | 'handover' | 'people' | 'start' | 'catalogue'> {
  const { registry, people, start } = sources;
  const toolSources = registry.toolSources?.bind(registry),
    toolsForModel = registry.toolsForModel?.bind(registry),
    toolFormForModel = registry.toolFormForModel?.bind(registry);
  return {
    run: capabilityRunner(registry),
    // The assistants of other systems (the assistants profile): listed and asked through the registry as the person,
    // with their live authority and their own token for the source, so the registry's checks hold on every question.
    handover: {
      list: persona =>
        registry.assistantsFor(audiencedActorOf(persona), {
          authorize: () => persona.authorize(),
          delegate: persona.delegate,
        }),
      ask: (persona, assistant, ask, signal) =>
        registry.ask(audiencedActorOf(persona), assistant, ask, {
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
    // lists nothing. One tool's form for a prepared start (D176 item 3), asked as the person for a model when the
    // model chooses the tool, by the same rule and its `describe` read's own switch (`toolFormForModel`).
    ...(toolSources && toolsForModel && toolFormForModel
      ? {
          catalogue: {
            sources: persona => toolSources(audiencedActorOf(persona), { forModel: true }).map(s => s.source),
            tools: async (persona, signal) =>
              (
                await toolsForModel(audiencedActorOf(persona), {
                  authorize: () => persona.authorize(),
                  delegate: persona.delegate,
                  ...(signal ? { signal } : {}),
                })
              ).tools,
            form: (persona, tool, signal) =>
              toolFormForModel(audiencedActorOf(persona), tool.connector, tool.ref, {
                authorize: () => persona.authorize(),
                delegate: persona.delegate,
                ...(signal ? { signal } : {}),
              }),
          },
        }
      : {}),
  };
}
