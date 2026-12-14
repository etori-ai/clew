import { registry } from '../connectors/registry';
import { postgresMandates } from '../threads/adapters/mandates-postgres';
import { clock, ids } from './ambient';

export const mandates = postgresMandates(registry, clock, ids);
