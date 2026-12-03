import type { ToolEndedEntry, ToolSentEntry, ToolStore } from '../ports';

/**
 * The tools module's store in memory (D25, D166): the unit tests' adapter, held to Postgres by
 * `tests/tool-store-contract.ts`. It keeps the audit rows it is given, in order, and nothing else. A check and its write
 * run with nothing between them, as the advisory lock gives in Postgres. `failing` makes the next write of that row
 * throw, as a store that does not answer would.
 */
export interface MemoryToolStore extends ToolStore {
  rows: Array<ToolSentEntry | ToolEndedEntry>;
  failing: { sent?: boolean; ended?: boolean };
}
const sameStart = (a: ToolSentEntry | ToolEndedEntry, b: ToolSentEntry | ToolEndedEntry) =>
  a.action === b.action &&
  a.actor === b.actor &&
  a.subject === b.subject &&
  a.details.operation === b.details.operation;
export function memoryToolStore(): MemoryToolStore {
  const self: MemoryToolStore = {
    rows: [],
    failing: {},
    async sent(entry) {
      if (self.failing.sent) throw new Error('the store does not answer');
      if (self.rows.some(row => sameStart(row, entry))) return false;
      self.rows.push(structuredClone(entry));
      return true;
    },
    async ended(entry) {
      if (self.failing.ended) throw new Error('the store does not answer');
      const same = self.rows.some(
        row =>
          sameStart(row, entry) &&
          row.action === 'tool.ended' &&
          row.details.outcome === entry.details.outcome &&
          (row.details.run ?? '') === (entry.details.run ?? '') &&
          (row.details.code ?? '') === (entry.details.code ?? ''),
      );
      if (same) return false;
      self.rows.push(structuredClone(entry));
      return true;
    },
  };
  return self;
}
