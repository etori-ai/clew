# Checking the catalogue and workbench connectors

## Contract checks

Run from the root with Bun and a free loopback port. These tests use synthetic actors, recorded replies and local test servers. They need no installation keys or live Eneo accounts.

```sh
bun test tests/db/entrance-catalogue.test.ts tests/unit/catalogue-access.test.ts tests/unit/assistant-catalogue.test.ts tests/unit/tools-profile.test.ts tests/unit/eneo-assistants.test.ts tests/unit/assistant-consult.test.ts tests/unit/handover.test.ts tests/unit/workbench-profile.test.ts tests/unit/workbench-connector.test.ts
```

- **Catalogue.** A person, the entrance and the assistant must agree on access. The tests cover views, actions, figures, tools and specialists, including revoked access during a read. An empty answer from a reachable source is complete. A failed source leaves the others usable and the search incomplete. A lost session fails the request. A revoked source must disappear from the rows and the list of sources that failed to answer.
- **Tools.** The tools profile tests exercise Clew's contract against fixtures. The Eneo checkout inspected on 2026-12-14 at `aec41bc0ea` contained a proposal for the tools profile. We found no native implementation under its backend source. No live Eneo tool call was made.
- **Specialists.** The existing Clew adapter speaks Eneo's external assistants and conversations APIs. The recorded listing and streamed answer exercise this mapping independently of handover and consultation in Clew. These checks do not establish native Clew profile support in Eneo or confirm a live user's access.
- **Workbench.** The connector tests exercise authenticated uploads and refusals, cleanup, inspection hints and the HTTP adapter. The reader is simulated there. Use the separate check below to detect changes in actual type inference.

## Workbench with the pinned reader

For an isolated check of the current code, run the following from the host with the pinned development tool runtime running. The check creates a fresh signed test connector with a temporary store. It calls the reader's actual `describeCsv` and `runQuery` functions via `docker exec` in `clew-tool-runtime-1`. This replaces the MCP transport, so it can check changes without restarting a deployed connector. It needs no database, Eneo account or live workbench material.

```sh
bun tests/workbench-pinned.ts
```

For the full signed HTTP and MCP path, use the local development compose services with the workbench profile enabled and registered, a running Clew server serving its public keys and an enabled workbench for the manager role. Changes to connector code require a fresh process. Restarting a workbench erases all its material, so use a disposable environment.

```sh
docker exec -w /workspace clew-app-1 bun scripts/check-workbench-precision.ts
```

The deployed check requires the local workbench URL. Both checks use a fresh actor and space, generated CSV and JSON Lines, and normal signed calls. Each releases that space and checks that the material list is empty. Success requires leading zeros and prefixed identifiers to survive, a correct explicit decimal sum, guidance if the plain sum is approximate, and either exact long identifiers or a specific refusal at upload. Authentication and transport errors fail the check.

### Findings on 2026-12-14

The original running workbench used the Eneo tool runtime pinned in `.devcontainer/compose.yaml` (v2.3.4, revision `6e062122b8`). Both the CSV and JSON Lines paths preserved `0012` and `0013`. Both lost the distinction between two 25-digit identifiers differing by one. Both produced an inexact plain sum of 0.10 and 0.20. Both returned 0.30 with `SUM(CAST(amount AS DECIMAL(18,2)))`. The test space was released. A separate check with the same reader showed one distinct DOUBLE for those identifiers and two distinct VARCHAR values after prefixing each with `ID`.

The connector now refuses unsafe integers in JSON numbers and detectable floating-point values outside the consecutive-integer range before committing the material. This conservative bound can reject large measurements too. The tests exercise the observed reader profile, including refusal and removal of the uploaded bytes. The isolated check passed for both input formats with the current connector. It also checked a leap day, a missing value, grouped counts and a decimal sum, and a JSON Lines export and reimport of returned rows. The export is a fixture serialization of the query result. The workbench profile has no file export endpoint. The running pre-change process passed those cases but failed the decimal hint and unsafe identifier checks as expected. The full deployed check with the updated connector still requires a fresh process.

### Opting in to exact input

Callers that have source strings and know the schema can use the [typed table extension](../../connectors/workbench/README.md#optional-typed-tables) with an updated connector.

```ts
import { typedWorkbenchTable } from '@clew/connectors';

const table = typedWorkbenchTable(
  [{ name: 'ocr', type: 'identifier' }, { name: 'amount', type: 'decimal', scale: 2 }],
  [['1234567890123456789012345', '1234567890123456.10'], ['1234567890123456789012345', '0.20']],
);
await registry.putMaterial(actor, connectorId, { space, name: 'Payments', ...table });
```

The signed isolated check passed with the pinned reader. The two 25-digit identifiers stayed distinct. The grouped sum was exactly `1234567890123456.30`. A leap day, `yes`, null and empty text survived inspection, query and a typed export and reimport. A second check sent the protected CSV and generated SQL through the existing HTTP/MCP installation and verified the same amounts, including a join by date. This exercised the deployed reader separately from the updated connector's typed upload handler. The existing process still runs the earlier handler.

This is an opt-in API for producers. Existing assistant reads and browser file uploads still use inference. A typed producer must start with exact source strings and know that the chosen workbench supports the extension. There is no automatic negotiation or fallback. Averages, division, chart values and expressions explicitly cast to floating point can still be approximate.

### Remaining limitations of inferred tables

The pinned engine infers types from CSV, including quoted cells. JSON Lines are converted to CSV. For example, a test column containing only the text `yes` and an empty cell was inferred as BOOLEAN. The missing-value check uses the unambiguous text `manual` and an empty cell. Prefix digit-only identifiers with letters before ingestion when they risk being interpreted as numbers. Keep the same prefix on both sides of a join. An inspection cannot recover digits already lost upstream or prove every source type was preserved.

For money, use a decimal precision and scale appropriate to the source **before** summing. The inspection hint guides this choice. It does not rewrite SQL, reject ordinary averages or guarantee exact ingestion of arbitrary decimals.
