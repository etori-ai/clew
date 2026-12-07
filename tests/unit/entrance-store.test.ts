import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { entranceStoreContract } from '../entrance-store-contract';

entranceStoreContract('memory', async () => {
  const store = memoryEntranceStore();
  return {
    store,
    own: name => name,
    audit: async subject => store.audit.filter(a => a.subject === subject),
  };
});
