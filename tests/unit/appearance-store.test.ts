import {
  memoryAppearanceStore,
  memoryCompanyAppearances,
} from '../../apps/server/src/modules/appearance/adapters/memory';
import { appearanceStoreContract, companyAppearancesContract } from '../appearance-store-contract';

appearanceStoreContract('memory', async () => {
  const store = memoryAppearanceStore();
  return { store, audit: async () => store.audit, subject: 'installation:appearance' };
});
companyAppearancesContract('memory', async () => memoryCompanyAppearances());
