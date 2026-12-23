/**
 * Isolated local contract check. The current connector is served in-process with a temporary store and a test
 * authority. The pinned development container supplies the actual engine without touching a running workbench.
 * Only generated CSV and fixed SQL from the fixture cross the boundary.
 */
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseManifest, remoteConnector } from '@clew/connectors/remote';
import { createConnector, manifest } from '../connectors/workbench/connector.mjs';
import { assertionFor, testJwks } from './connector-authority';
import { Registry } from './registry';
import { verifyWorkbench } from './workbench-precision';

const reader = `
import {describeCsv, runQuery} from './src/tools/tabular/engine/duckdb.ts';
const {csv,sql}=await Bun.stdin.json();
const csvPath='/tmp/clew-fixture-'+crypto.randomUUID()+'.csv';
try {
  await Bun.write(csvPath,csv);
  if(sql) console.log(JSON.stringify(await runQuery({csvPath,sql})));
  else {
    const sheet=await describeCsv(csvPath);
    console.log(JSON.stringify({files:[{sheets:[{name:'Sheet1',columns:sheet.columns, parsed_rows:sheet.rowCount,
      rejected_rows:sheet.rejectedRows, sample_rows:sheet.sampleRows}]}]}));
  }
} finally {
  await Bun.file(csvPath).unlink();
  if (await Bun.file(csvPath).exists()) throw new Error('Fixture cleanup failed');
}
`;
async function read(url: string, sql?: string) {
  const response = await connector.handle(new Request(url));
  if (!response.ok) throw new Error('Fixture download failed');
  const input = JSON.stringify({ csv: await response.text(), sql });
  return JSON.parse(
    execFileSync('docker', ['exec', '-i', 'clew-tool-runtime-1', 'bun', '-e', reader], {
      input,
      encoding: 'utf8',
      timeout: 30000,
    }),
  );
}
const secret = 'test-secret-test-secret';
const directory = mkdtempSync(join(tmpdir(), 'clew-precision-'));
const connector = createConnector({
  jwks: testJwks,
  secret,
  directory,
  fileOrigin: 'http://workbench:4057',
  log: () => {},
  engine: {
    inspect: ({ files }) => read(files[0]!.url),
    query: ({ file, sql }) => read(file.url, sql),
  },
});
try {
  const registry = new Registry();
  registry.register(
    remoteConnector(parseManifest(manifest, 'workbench'), {
      url: 'http://workbench:4057',
      key: secret,
      assert: assertionFor('workbench', secret),
      fetch: (input, init) => connector.handle(new Request(input, init)),
    }),
  );
  await verifyWorkbench(registry);
} finally {
  connector.close();
  rmdirSync(directory);
}
