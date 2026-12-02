import { postgresGroups, postgresUnits } from '../connectors/adapters/postgres';
import { registry } from '../connectors/registry';
import { logPort } from '../logging';
import { postgresEntranceStore } from '../modules/entrances/adapters/postgres';
import type { EntranceNamesPort } from '../modules/entrances/ports';
import { entranceUsecases } from '../modules/entrances/usecases';
import { clock, ids } from './ambient';
import { registryCatalogue } from './entrance-catalogue';

/**
 * Audience entrances (D165): their documents in Postgres, what they point at answered by the connector registry for each
 * person (`registryCatalogue`), and the names of the units and groups their audiences name from the directory Clew has
 * been pushed (D68), which the editors' pages show.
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
export const entrances = entranceUsecases({
  store: postgresEntranceStore(),
  catalogue: registryCatalogue(registry),
  names,
  clock,
  ids,
  log: logPort('entrances', 'warn'),
});
