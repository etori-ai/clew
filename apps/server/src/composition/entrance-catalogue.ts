import {
  audiencedActorOf,
  inAudience,
  menuEligible,
  menuRowOf,
  type Capability,
  type Registry,
} from '@clew/connectors';
import type { EntranceCatalogue } from '../modules/entrances/ports';
import { registryEntranceTools } from '../connectors/tools';
import { registryItemNames } from '../connectors/entrance-names';

/**
 * The entrances' catalogue over the connector registry (D178, the system design for entrances, sections 3 and 6): what
 * connected systems declare, answered for one person by the registry's own checks, so an item resolves exactly where
 * the thing would be offered anywhere else in Clew. A file of its own, over a registry it is handed, so the binding is
 * tested on a registry of the test's own (`tests/db/entrance-catalogue.test.ts`) and the server's is bound in
 * `composition/entrances.ts`.
 *
 * - A view is a read with a view that opens without input (D40's rule for the menu, not the administrator's choice of
 *   rows), which the person may call; its name is its menu row's label or its title.
 * - A figure is an area's figure the person would be shown on Hem: their area, a figure declared, and not switched off
 *   by an administrator (D54). Its value is read as Hem reads one, with its `opens` resolved for the person.
 * - An action is one that stands by itself (`Registry.standaloneActions`).
 * - An assistant is one the sources list for the person, each asked within the registry's budget, with whether every
 *   source answered (`Registry.assistantsListed`), so an answer missing a failed source is not kept.
 * - A tool (D179) is offered from the sources' listing for the person (`Registry.toolsListed`), and a placed one is
 *   checked by its declaration as the person (`Registry.toolDeclaration`), never looked for in a listing (D179 item 2):
 *   `not-found`, `denied` and `invalid` say they may not run it; a source that failed or did not answer in time makes
 *   the answer not complete (`registryEntranceTools`).
 * - An item that does not resolve for an editor is still named when its connector is one they may know of (D23),
 *   by `registryItemNames`.
 *
 * The governance is read again once per answer (`refresh`), by the use case before its reads, not by each read.
 *
 * The count under "Erbjuds" asks the same of every person of an audience (`composition/entrance-reach.ts`), through the
 * two rules below and the registry's own.
 */

/** A capability as a view an entrance may place: its menu row, when it is a read with a view that opens without input. */
export const placeableView = (capability: Capability) => (menuEligible(capability) ? menuRowOf(capability) : undefined);
/** Whether an area's figure is one a person who has the area is shown: declared, and not switched off on Hem (D54). */
export const figureShown = (registry: Registry, connector: string, area: string) => {
  const definition = registry.connector(connector)?.areas.find(a => a.id === area);
  return !!definition && registry.figureEnabled(connector, definition);
};

export function registryCatalogue(registry: Registry): EntranceCatalogue {
  return {
    refresh: () => registry.refreshGovernance(),
    async views(persona) {
      const actor = audiencedActorOf(persona);
      const pages = new Map(registry.views(actor).map(view => [view.capability, view.page]));
      return registry.capabilitiesFor(actor).flatMap(({ connector, capability }) => {
        const row = placeableView(capability);
        if (!row) return [];
        const page = pages.get(capability.name);
        return [
          {
            capability: capability.name,
            name: row.label,
            ...(capability.description ? { description: capability.description } : {}),
            connector: connector.id,
            source: connector.source,
            ...(page ? { page } : {}),
          },
        ];
      });
    },
    async figures(persona) {
      const areas = await registry.areas(audiencedActorOf(persona), { figures: false });
      return areas.flatMap(area =>
        figureShown(registry, area.connector, area.id)
          ? [{ connector: area.connector, area: area.id, name: area.title, source: area.source }]
          : [],
      );
    },
    async figure(persona, connector, area) {
      // That area alone: one tile is one read of its source, not of every figure the connector has.
      const areas = await registry.areas(audiencedActorOf(persona), {
        connector,
        area,
        authorize: () => persona.authorize(),
      });
      const found = areas.find(a => a.id === area);
      if (!found) return undefined;
      // An area the person has whose figure is not declared, or switched off, is not a figure they may be shown.
      return figureShown(registry, connector, area) ? found.figure : undefined;
    },
    async actions(persona) {
      return registry.standaloneActions(audiencedActorOf(persona)).map(action => ({
        capability: action.capability,
        name: action.title,
        ...(action.description ? { description: action.description } : {}),
        connector: action.connector,
        source: action.source,
      }));
    },
    async assistants(persona) {
      // The person's own token for the source goes with it, as on Ny fråga: a source that decides by it lists nothing without.
      const listed = await registry.assistantsListed(audiencedActorOf(persona), {
        authorize: () => persona.authorize(),
        ...(persona.delegate ? { delegate: persona.delegate } : {}),
      });
      return {
        assistants: listed.assistants.map(assistant => ({
          id: assistant.id,
          name: assistant.name,
          ...(assistant.description ? { description: assistant.description } : {}),
          connector: assistant.id.slice(0, assistant.id.indexOf(':')),
          source: assistant.source,
        })),
        complete: listed.complete,
        silent: listed.silent,
      };
    },
    ...registryEntranceTools(registry),
    named: registryItemNames(registry),
    inAudience: (audience, persona) => inAudience(audience, audiencedActorOf(persona)),
  };
}
