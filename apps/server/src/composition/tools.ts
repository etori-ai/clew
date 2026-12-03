import { registry } from '../connectors/registry';
import { registryToolSources } from '../connectors/tools';
import { postgresToolStore } from '../modules/tools/adapters/postgres';
import { toolUsecases } from '../modules/tools/usecases';
import { clock } from './ambient';
import { logPort } from '../logging';

/**
 * Tools of connected systems (D166): the registry's tools entry points as the person (`registryToolSources`), and a
 * start's two audit rows in Postgres, the one thing Clew keeps of a run.
 */
export const tools = toolUsecases({
  sources: registryToolSources(registry),
  store: postgresToolStore(),
  clock,
  log: logPort('tools', 'warn'),
});
