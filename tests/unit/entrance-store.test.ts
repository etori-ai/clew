import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { entranceStoreContract } from '../entrance-store-contract';

entranceStoreContract('memory', async () => {
  const store = memoryEntranceStore();
  return {
    store,
    own: name => name,
    person: async name => {
      store.person(name, true);
      return name;
    },
    deactivate: async person => store.person(person, false),
    audit: async subject => store.audit.filter(a => a.subject === subject),
  };
});
