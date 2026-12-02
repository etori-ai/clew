import { audiencedActorOf, inAudience, menuEligible, menuRowOf, type Registry } from '@clew/connectors';
import type { EntranceCatalogue } from '../modules/entrances/ports';

/**
 * The entrances' catalogue over the connector registry (D165, the system design for entrances, sections 3 and 6): what
 * connected systems declare, answered for one person by the registry's own checks, so an item resolves exactly where
 * the thing would be offered anywhere else in Clew. A file of its own, over a registry it is handed, so the binding is
 * tested on a registry of the test's own (`tests/db/entrance-catalogue.test.ts`) and the server's is bound in
 * `composition/entrances.ts`.
 *
 * - A view is a read with a view that opens without input (D40's rule for the menu, not the administrator's choice of
 *   rows), which the person may call; its name is its menu row's label or its title.
 * - A figure is an area's figure the person would be shown on Hem: their area, a figure declared, and not switched off
 *   by an administrator (D54). Its value is read as Hem reads one, with its `opens` resolved for the person.
 * - An action is one that stands by itself (`Registry.standaloneActions`), after the governance is read again.
 * - An assistant is one the sources list for the person, each asked within the registry's budget.
 */
export function registryCatalogue(registry: Registry): EntranceCatalogue {
  return {
    async views(persona) {
      const actor = audiencedActorOf(persona);
      const pages = new Map(registry.views(actor).map(view => [view.capability, view.page]));
      return registry.capabilitiesFor(actor).flatMap(({ connector, capability }) => {
        const row = menuEligible(capability) ? menuRowOf(capability) : undefined;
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
      return areas.flatMap(area => {
        const declared = registry.connector(area.connector)?.areas.find(a => a.id === area.id);
        const shown = registry.governance(area.connector).areas?.[area.id]?.figure !== false;
        return declared?.figure && shown
          ? [{ connector: area.connector, area: area.id, name: area.title, source: area.source }]
          : [];
      });
    },
    async figure(persona, connector, area) {
      const areas = await registry.areas(audiencedActorOf(persona), {
        connector,
        authorize: () => persona.authorize(),
      });
      const found = areas.find(a => a.id === area);
      if (!found) return undefined;
      const declared = registry.connector(connector)?.areas.find(a => a.id === area);
      // An area the person has whose figure is not declared, or switched off, is not a figure they may be shown.
      return declared?.figure && registry.governance(connector).areas?.[area]?.figure !== false
        ? found.figure
        : undefined;
    },
    async actions(persona) {
      await registry.refreshGovernance();
      return registry.standaloneActions(audiencedActorOf(persona)).map(action => ({
        capability: action.capability,
        name: action.title,
        ...(action.description ? { description: action.description } : {}),
        connector: action.connector,
        source: action.source,
      }));
    },
    async assistants(persona) {
      const listed = await registry.assistantsFor(audiencedActorOf(persona), { authorize: () => persona.authorize() });
      return listed.map(assistant => ({
        id: assistant.id,
        name: assistant.name,
        ...(assistant.description ? { description: assistant.description } : {}),
        connector: assistant.id.slice(0, assistant.id.indexOf(':')),
        source: assistant.source,
      }));
    },
    inAudience: (audience, persona) => inAudience(audience, audiencedActorOf(persona)),
  };
}
