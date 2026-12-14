/**
 * Local integration check for the devcontainer's registered workbench. A synthetic actor, only generated rows and
 * its own space. The installation signs requests exactly as for any other connector. No environment key is printed.
 */
import { verifyWorkbench } from '../tests/workbench-precision';
import { resolve } from 'node:path';
import { closeDatabase } from '@clew/db';
import { readConnector } from '@clew/db/connectors';
import { parseManifest } from '@clew/connectors/remote';
import { Registry } from '@clew/connectors';
import { registerConnector, sourceOf } from '../apps/server/src/connectors/remote';
import { governanceOf } from '../apps/server/src/connectors/usecases/admin';

const id = 'workbench';
async function verify() {
  process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
  const row = await readConnector(id);
  if (!row || row.bundled || row.state !== 'enabled' || row.url !== 'http://workbench:4057')
    throw new Error('Enable the local development workbench before running this check.');
  const registry = new Registry();
  registerConnector(registry, sourceOf(row), parseManifest(row.manifest, id));
  registry.govern(id, governanceOf(row));
  await verifyWorkbench(registry);
}

try {
  await verify();
} finally {
  await closeDatabase();
}
