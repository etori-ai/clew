import { memoryToolStore, type MemoryToolStore } from '../../apps/server/src/modules/tools/adapters/memory';
import { toolStoreContract } from '../tool-store-contract';

/** The tools store contract (D25, D166) against the memory adapter. */
let n = 0;
toolStoreContract('memory', async () => {
  const store: MemoryToolStore = memoryToolStore();
  const subject = `tool:test-${++n}:letter`;
  return {
    store,
    subject,
    rows: async () =>
      store.rows
        .filter(r => r.subject === subject)
        .map(r => ({ actor: r.actor, action: r.action, subject: r.subject, details: { ...r.details } })),
  };
});
