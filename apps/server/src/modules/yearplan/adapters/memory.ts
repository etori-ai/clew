import type { EntryRecord, UnitNode, YearPlanAudit, YearPlanDirectory, YearPlanStore } from '../model';

/**
 * The year plan's store in memory (D25, D168): the unit tests' adapter, held to Postgres by
 * `tests/year-plan-store-contract.ts`. A transaction is a snapshot; a throw rolls the entries and the audit rows back.
 */
export interface MemoryYearPlanStore extends YearPlanStore {
  audit: YearPlanAudit[];
}
const inOrder = (a: EntryRecord, b: EntryRecord) =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
export function memoryYearPlanStore(): MemoryYearPlanStore {
  let rows = new Map<string, EntryRecord>();
  let queue: Promise<unknown> = Promise.resolve();
  const entries = (organisationId: string) =>
    [...rows.values()]
      .filter(e => e.organisationId === organisationId)
      .sort(inOrder)
      .map(e => structuredClone(e));
  const self: MemoryYearPlanStore = {
    audit: [],
    entries: async organisationId => entries(organisationId),
    transaction(fn) {
      // One at a time, as the advisory lock gives in Postgres.
      const run = queue.then(async () => {
        const before = {
          rows: new Map([...rows].map(([id, e]) => [id, structuredClone(e)])),
          audit: self.audit.length,
        };
        try {
          return await fn({
            lock: async () => undefined,
            entries: async organisationId => entries(organisationId),
            entry: async (organisationId, id) => {
              const found = rows.get(id);
              return found && found.organisationId === organisationId ? structuredClone(found) : undefined;
            },
            insert: async entry => {
              if (rows.has(entry.id)) throw new Error('duplicate year plan entry ' + entry.id);
              rows.set(entry.id, structuredClone(entry));
            },
            update: async entry => {
              const current = rows.get(entry.id);
              if (!current || current.organisationId !== entry.organisationId) return;
              rows.set(entry.id, { ...structuredClone(entry), createdAt: current.createdAt });
            },
            remove: async (organisationId, id) => {
              if (rows.get(id)?.organisationId === organisationId) rows.delete(id);
            },
            audit: async entry => {
              self.audit.push(structuredClone(entry));
            },
          });
        } catch (error) {
          rows = before.rows;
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
/** The organisation's units in memory: what a test says the directory holds. */
export function memoryYearPlanDirectory(units: Record<string, UnitNode[]> = {}): YearPlanDirectory & {
  set(organisationId: string, units: UnitNode[]): void;
} {
  const held = new Map(Object.entries(units));
  return {
    units: async organisationId => structuredClone(held.get(organisationId) ?? []),
    set: (organisationId, next) => void held.set(organisationId, next),
  };
}
