import { memoryYearPlanStore } from '../../apps/server/src/modules/yearplan/adapters/memory';
import { yearPlanStoreContract } from '../year-plan-store-contract';

let n = 0;
yearPlanStoreContract('memory', async () => {
  const store = memoryYearPlanStore();
  const run = `org-${++n}`;
  return {
    store,
    organisations: [`${run}-a`, `${run}-b`],
    audit: async subject =>
      store.audit
        .filter(a => a.subject === subject)
        .map(a => ({ actor: a.actor, action: a.action, details: a.details ?? {} })),
  };
});
