import type { ToolAuditEntry, ToolStore } from '../ports';

/**
 * The tools module's store in memory (D25, D166): the unit tests' adapter. It keeps the audit rows it is given, in
 * order, and nothing else; `failing` makes the next write throw, as a store that does not answer would.
 */
export interface MemoryToolStore extends ToolStore {
  rows: ToolAuditEntry[];
  failing: boolean;
}
export function memoryToolStore(): MemoryToolStore {
  const self: MemoryToolStore = {
    rows: [],
    failing: false,
    async audit(entry) {
      if (self.failing) throw new Error('the store does not answer');
      self.rows.push(structuredClone(entry));
    },
  };
  return self;
}
