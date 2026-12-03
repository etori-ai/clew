import { audiencedActorOf, menuRowOf, type Registry } from '@clew/connectors';
import type { EntranceCatalogue } from '../modules/entrances/ports';

/**
 * What an editor's check names an item by that does not resolve for them (D165; the system design, section 4): a
 * view, an action or a figure of a connector they may know of, `Registry.visible` (D23: registered, switched on and they
 * in its audience), whose manifest still has the capability or the area. A view by its menu row or its title, an
 * action by its title, a figure by its area's title, each with the connector's system. Anything else names nothing: a
 * connector they are outside the audience of, one switched off or removed, a capability or an area the manifest no
 * longer has. A factory over the registry it is handed, so the unit suites bind it to one of their own and
 * `composition/entrance-catalogue.ts` to the server's.
 */
export function registryItemNames(
  registry: Pick<Registry, 'visible' | 'connector' | 'find'>,
): NonNullable<EntranceCatalogue['named']> {
  return (persona, target) => {
    const actor = audiencedActorOf(persona);
    if (target.kind === 'figure') {
      const connector = registry.visible(actor, target.connector) ? registry.connector(target.connector) : undefined;
      const area = connector?.areas.find(a => a.id === target.area);
      return connector && area ? { name: area.title, source: connector.source } : undefined;
    }
    const found = registry.find(target.capability);
    if (!found || !registry.visible(actor, found.connector.id)) return undefined;
    const { capability, connector } = found;
    const name = target.kind === 'view' ? (menuRowOf(capability)?.label ?? capability.title) : capability.title;
    return { name, source: connector.source };
  };
}
