import { audiencedActorOf, inAudience, type AudiencedActor, type Registry } from '@clew/connectors';
import { readEveryAccess } from '@clew/db/auth';
import { personFields } from '../person-context';
import type { EntranceReach, ReachTarget } from '../modules/entrances/ports';
import { figureShown, placeableView } from './entrance-catalogue';

/**
 * The count under "Erbjuds" (D165 item 7; the system design for entrances, section 6) over the connector registry: of the
 * people the directory has pushed who are in an audience, how many Clew would offer each view, figure and action to. A
 * person is asked about exactly as the entrances' catalogue asks for them when they read an entrance
 * (`registryCatalogue`): a view is a read they may call (`Registry.allowed`) that can be placed as a view, an action one
 * of `Registry.standaloneActions`, a figure an area they have (`Registry.areaFor`) whose figure is declared and shown. So
 * the count and what a reader is answered cannot drift apart. It says who may be offered a thing, not who has access in
 * the source, which answers only when asked as that person.
 *
 * One pass over the people, every target asked of each: people times targets checks in memory, each a few map lookups,
 * and no read of a connected system. A file of its own, over a registry and the people it is handed, so the rule is
 * tested on a registry of the test's own (`tests/db/entrance-reach.test.ts`) and the server's is bound in
 * `composition/entrances.ts`. Sums only: nothing here logs or returns who.
 */
export function registryReach(registry: Registry, people: () => Promise<readonly AudiencedActor[]>): EntranceReach {
  const offered = (actor: AudiencedActor, target: ReachTarget): boolean => {
    switch (target.kind) {
      case 'view': {
        const found = registry.allowed(actor, target.capability);
        return !!found && !!placeableView(found.capability);
      }
      case 'action':
        return registry.standaloneAction(actor, target.capability);
      case 'figure':
        return (
          !!registry.areaFor(actor, target.connector, target.area) &&
          figureShown(registry, target.connector, target.area)
        );
    }
  };
  const within = async (audience: Parameters<typeof inAudience>[0]) =>
    (await people()).filter(actor => inAudience(audience, actor));
  return {
    async count(audience, targets) {
      const readers = await within(audience);
      const counts = targets.map(() => 0);
      for (const actor of readers)
        for (let i = 0; i < targets.length; i++) if (offered(actor, targets[i]!)) counts[i]!++;
      return { of: readers.length, counts };
    },
    async anyone(audience, targets) {
      const readers = await within(audience);
      return { of: readers.length, anyone: targets.map(target => readers.some(actor => offered(actor, target))) };
    },
  };
}

/**
 * The people the directory has pushed, as the registry would be asked about each of them: every enabled person with an
 * access grant, built from the grant and the groups exactly as their session is (`personFields`, `audiencedActorOf`).
 * Two reads, whatever the number of people.
 */
export async function directoryPeople(): Promise<AudiencedActor[]> {
  return (await readEveryAccess()).map(({ access, groups }) => audiencedActorOf(personFields(access, groups, '')));
}

/**
 * The people kept for a short time, so a page that reads the counts and then saves a draft reads the directory once: a
 * change pushed meanwhile is counted from the next read on. A read that fails is not kept.
 */
export function keptPeople(
  read: () => Promise<AudiencedActor[]>,
  clock: () => Date,
  ms: number,
): () => Promise<AudiencedActor[]> {
  let kept: { until: number; people: Promise<AudiencedActor[]> } | undefined;
  return () => {
    const now = clock().getTime();
    if (kept && kept.until > now) return kept.people;
    const people = read();
    const entry = { until: now + ms, people };
    kept = entry;
    people.catch(() => {
      if (kept === entry) kept = undefined;
    });
    return people;
  };
}
