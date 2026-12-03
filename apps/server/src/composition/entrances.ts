import type { ManifestBreak, ManifestLoss } from '@clew/contracts';
import { postgresGroups, postgresUnits } from '../connectors/adapters/postgres';
import { registry } from '../connectors/registry';
import { logPort } from '../logging';
import { postgresEntranceStore } from '../modules/entrances/adapters/postgres';
import { compiledChecks } from '../modules/entrances/adapters/checks';
import { brokenPlacements } from '../modules/entrances/domain';
import type { EntranceNamesPort } from '../modules/entrances/ports';
import { entranceUsecases } from '../modules/entrances/usecases';
import { clock, ids } from './ambient';
import { registryCatalogue } from './entrance-catalogue';
import { directoryPeople, keptPeople, registryReach } from './entrance-reach';
import { colleagueOf, directoryContacts, postgresContactReads } from './entrance-contacts';
import { staff } from './people';
import { entranceKeeping } from '../session-entry-points';

/**
 * Audience entrances (D165): their documents in Postgres, what they point at answered by the connector registry for each
 * person (`registryCatalogue`), how many of an audience Clew would offer a thing counted over the people the directory
 * has pushed (`registryReach`), the names of the units and groups their audiences name from the directory Clew has
 * been pushed (D68), which the editors' pages show, and who holds a page's contact role for a reader
 * (`directoryContacts`).
 */
const units = postgresUnits();
const groups = postgresGroups();
const names: EntranceNamesPort = {
  async names(wanted) {
    const pick = (rows: Array<{ id: string; label: string }>, ids: readonly string[]) => {
      const set = new Set(ids);
      return Object.fromEntries(rows.filter(r => set.has(r.id)).map(r => [r.id, r.label]));
    };
    const [unitRows, groupRows] = await Promise.all([
      wanted.units.length ? units.list() : [],
      wanted.groups.length ? groups.list() : [],
    ]);
    return { units: pick(unitRows, wanted.units), groups: pick(groupRows, wanted.groups) };
  },
};
/** How long the people of the directory are kept for the count: a page's read and the save after it read them once. */
const PEOPLE_KEPT_MS = 30_000;
const store = postgresEntranceStore();
export const entrances = entranceUsecases({
  store,
  catalogue: registryCatalogue(registry),
  checks: compiledChecks(),
  names,
  reach: registryReach(registry, keptPeople(directoryPeople, clock, PEOPLE_KEPT_MS)),
  directory: directoryContacts(postgresContactReads(colleagueOf(staff.person))),
  clock,
  ids,
  log: logPort('entrances', 'warn'),
});
// The session's answer says whether the person keeps an entrance (`keepsEntrance`), from who keeps each, no document.
entranceKeeping.keeps = persona => entrances.keeps(persona);
/**
 * The items of every entrance, draft and published, that a connector's changed manifest would break (the system design
 * for entrances, section 4): what the connectors' administration shows beside the offered change, after it has checked
 * `admin.connectors`. The connectors' administration imports no module; this is the port it is handed
 * (`AdminDeps.placements`).
 */
export const entrancePlacements = async (
  connector: string,
  losses: readonly ManifestLoss[],
): Promise<ManifestBreak[]> => (losses.length ? brokenPlacements(await store.list(), connector, losses) : []);
