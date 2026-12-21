import {
  EMPTY_APPEARANCE,
  type AppearanceAuditEntry,
  type AppearanceRecord,
  type AppearanceStore,
  type CompanyAppearances,
} from '../ports';
import { lookOf } from '../domain';

/**
 * The appearance store in memory (D25, D98): the unit tests' adapter, held to Postgres by
 * `tests/appearance-store-contract.ts`. A transaction is a snapshot; a throw rolls the record and its audit row back.
 */
export interface MemoryAppearanceStore extends AppearanceStore {
  audit: AppearanceAuditEntry[];
}
export function memoryAppearanceStore(): MemoryAppearanceStore {
  let record: AppearanceRecord = EMPTY_APPEARANCE;
  let queue: Promise<unknown> = Promise.resolve();
  const self: MemoryAppearanceStore = {
    audit: [],
    async read() {
      return structuredClone(record);
    },
    async look() {
      return lookOf(structuredClone(record));
    },
    async readName() {
      return record.name;
    },
    transaction(fn) {
      // One at a time, as the row lock gives in Postgres.
      const run = queue.then(async () => {
        const before = { record, audit: self.audit.length };
        try {
          return await fn({
            read: async () => structuredClone(record),
            write: async next => {
              record = structuredClone(next);
            },
            audit: async entry => {
              self.audit.push(structuredClone(entry));
            },
          });
        } catch (error) {
          record = before.record;
          self.audit.length = before.audit;
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
  return self;
}
/** The companies' records in memory, one store each, with the audit rows of all of them in one list. */
export function memoryCompanyAppearances(): CompanyAppearances & { audit(): AppearanceAuditEntry[] } {
  const stores = new Map<string, MemoryAppearanceStore>();
  const of = (unitId: string) => {
    const held = stores.get(unitId) ?? memoryAppearanceStore();
    stores.set(unitId, held);
    return held;
  };
  return {
    of,
    async saved() {
      const rows = await Promise.all(
        [...stores].map(async ([unitId, store]) => {
          const { theme, logo } = await store.look();
          return { unitId, theme: theme !== null, logo: logo !== null };
        }),
      );
      return rows.filter(row => row.theme || row.logo).sort((a, b) => (a.unitId < b.unitId ? -1 : 1));
    },
    audit: () => [...stores.values()].flatMap(store => store.audit),
  };
}
