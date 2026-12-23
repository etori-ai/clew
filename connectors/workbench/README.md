# workbench: a person's working material, asked small questions of

The workbench of D176 item 5 ([the assistant and the catalogue](../../docs/architecture/assistant-and-catalogue.md)):
a file a person hands Clew's assistant, and a table Clew keeps from a read too long to hand a model, held for a few
hours and asked small questions of, so that the whole of either never enters Clew's database or a model's context.
Clew holds a reference that expires; this service holds the material. It is Clew's own function, served as a connector
because what it holds must stay out of Clew; its engine is its own instance of the Eneo project's tool runtime, which
reads a table with DuckDB and answers a query in SQL. An independent Node service behind the connector protocol that
imports nothing from the rest of the repository (D21), and nothing in `apps/` or `packages/` imports it.

Everything here is made up in the tests. Nothing is kept past the process: **a restart erases everything**, and an item
the person still has a reference to in Clew then answers `not-found`.

## The profile

The manifest declares `workbench: { material, inspect, query, bars, lines }`, five reads of its own, every one
`model: false`: Clew's assistant reaches them through Clew's own tools, never as a tool of the model, and no menu,
search or page names them. The shapes are `packages/contracts/src/workbench.ts`, mirrored here and never imported.

| Read | Input | Answer |
|---|---|---|
| `workbench.material` | `{ space }` | `{ items }`: the person's items in the space that still exist, oldest first |
| `workbench.inspect` | `{ space, item, sheet? }` | The item's columns with their types and a short profile (every distinct value when there are at most 20, else a few examples; the least and greatest; a hint from the engine, such as how to cast numbers written with a decimal comma), its row count and its first five rows |
| `workbench.query` | `{ space, item, sheet?, with?, sql }` | `{ columns, rows, truncated? }`, at most 200 columns and 500 rows; or `{ problem }` |
| `workbench.bars` | the query's input with `title` and `unit?` | `{ series }`, Clew's `series` body (view `series`, chart `bar`): the first column the categories, at most 100, and every other column a series of numbers, at most six; or `{ problem }` |
| `workbench.lines` | as `bars` | as `bars`, chart `line`, the categories points in time |

`sql` is one SELECT, up to 10 000 characters, over the item as the table `t`; `with` joins up to four more of the
person's items in the same space, each under a name of its own (`[a-z][a-z0-9_]*`, never `t`), and `sheet` picks a
workbook's sheet (the first when none is named; ignored for a CSV). A query the engine refuses, a column that does not
exist, a value that is no number in a chart, is answered as `{ problem }` with the engine's own words, at most 600
characters, in the engine's language, for the assistant to correct its query: it is never an error and never logged.

Two routes, which are not capabilities:

- `POST /clew/workbench/put`. The body is the item's bytes (`application/octet-stream`), at most 20 MiB. What they
  are is the assertion's `material` claim alone: `{ space, kind: 'file' | 'table', name, mediaType }`. Answers
  `{ item }`: `{ ref, kind, name, size, sha256, rows, columns, sheets?, expires }`, where `size` and `sha256` are of the
  bytes received, whatever is stored.
- `POST /clew/workbench/release`. The body is `{ space, item? }`: one item, or the whole space. Answers 204, also for
  what is gone already or was never the person's.

### How the `material` claim is verified

`verification.mjs` is the shared verifier, byte for byte the same file in every connector folder (a unit test holds
them equal), and it knows the files route's `file` claim but not `material`. This connector does not change it. It
calls it as every connector does: the signature, the audience, the transport key, the single use of `jti`, and the
D117 binding of the token to the route (`path`) and to the exact bytes of the body (`body`, the SHA-256 of the body in
base64url) are checked there, so a put's assertion is bound to the bytes it names. Then `connector.mjs` reads the
`material` claim from the verified token's payload and requires it on `/clew/workbench/put` and refuses a token that
carries one on any other route (401, `denied`). The claim is checked for shape (a UUID space, a kind, a name of one to
200 characters with no control character or slash, a media type) and refused as `invalid` otherwise. Clew's signer
puts the claim in a put's assertion beside `path: '/clew/workbench/put'` and the bytes' `body` digest, with no
`capability` and no callback grant, as it binds the `file` claim on the tools' files route.

## The rules

- **As the person.** Every read and route is done as the verified assertion's person; the body's `actor` is not read.
- **A space is one person's.** A space is bound to the person of its first put. To anyone else it does not exist: it
  lists nothing, a put into it and any item in it are `not-found` (`Arbetsmaterialet finns inte.`), the same answer as
  for an item that never was, and their release leaves it as it is.
- **What a put takes.** A `file` is a table by its name's ending, `.csv`, `.tsv` or `.xlsx` (any case), whatever its
  media type says. A CSV or TSV that is not UTF-8 is read as Windows-1252 and stored as UTF-8, which the engine needs.
  A workbook is stored as it came. By default a `table` is JSON Lines in UTF-8 (`application/x-ndjson`), one object per line, at
  most 50 000 rows and 200 columns. The engine is asked to read the item before the put is answered; what it cannot
  read is refused and nothing of it is kept, bytes included.
- **Bounds.** At most 20 items in a space and 20 MiB a file. Per person, at most `WORKBENCH_PERSON_ITEMS` items and
  `WORKBENCH_PERSON_MB` in all, and for everyone together `WORKBENCH_TOTAL_MB`, counted in the bytes stored.
- **Expiry.** An item lives a fixed time from its put, `WORKBENCH_LIFETIME_MINUTES` (eight hours unless set), told in
  `expires`, and is then erased with its bytes, whether anyone asks again or not (a sweep runs every minute and before
  every request). A release erases at once.
- **Bodies.** `http.mjs` is the listener every connector shares, hello's file with this name in its log line, served
  with one limit, a put's 20 MiB: past it nothing more is read and the answer is 413. A route that takes JSON is
  refused past a megabyte by `connector.mjs` before its assertion is read.
- **Where.** The items in memory, the bytes in a directory of the workbench's own (`WORKBENCH_DIRECTORY`, one file per
  item, mode 0600, named by its id), on a tmpfs in both compose files. A new process erases what an earlier one left
  there.

### A table is stored as CSV

The runtime pinned here (Eneo v2.3.4) reads `.csv`, `.tsv` and `.xlsx` only; it refuses a `.jsonl` with
`UNSUPPORTED_FILE` (tried against the running image). Its newer source reads JSON Lines, but no published image has it
yet. So a `table`'s JSON Lines are written as a CSV before the engine sees them: one column per key in the order the
keys first appear, a nested object's keys as dotted names (`chef.namn`), an array or a value of another kind as its
JSON text, a missing key or a `null` as an empty field. A column is one path of keys in every row: two fields that
would make the same name by different paths, a key with a dot (`{"order.amount":12}`) and a nested one
(`{"order":{"amount":45}}`), in one row or in two, are refused with the column's name, since one column could hold only
one of them. The engine then guesses each column's type from the text, so a
code such as `0012` may be read as a number where JSON Lines would have kept it text. When an image that reads JSON
Lines is pinned, `tableAsCsv` in `material.mjs` can go and a table be stored as it came.

### Optional typed tables

Clew can explicitly send a `table` with the signed media type `application/vnd.clew.typed-table.v1+ndjson`.
This extension requires an updated connector. Older versions refuse the media type. Do not retry an exact table
with inference after a refusal. The UTF-8 body is JSON Lines with a schema followed by positional arrays.

```jsonl
{"columns":[{"name":"ocr","type":"identifier"},{"name":"amount","type":"decimal","scale":2},{"name":"day","type":"date"},{"name":"note","type":"text"}]}
["1234567890123456789012345","1234567890123456.10","2024-02-29",null]
["1234567890123456789012345","0.20","2024-03-01",""]
```

All cells are strings or explicit null. Identifiers must be nonempty. Text preserves an empty string. Dates are
calendar dates in YYYY-MM-DD. Decimal strings use a dot and exactly the declared scale (0 to 18), with at most
38 digits including the fraction. No exponent or rounding. Each column has a unique name ignoring case. The
ordinary bounds on rows, columns and request bytes apply. Strings are limited to 4000 UTF-16 code units per cell.

The connector validates the values before storing tagged text as CSV. Base64 is an encoding, not encryption.
It checks that the reader retained the columns and rows as text. A SQL projection over each typed table decodes
the cells into VARCHAR, DECIMAL(38, scale) or DATE. Names are quoted identifiers. No cell value becomes SQL.
The inspection shows decoded sample rows and declared SQL types. The query result carries decimal values as
strings. Charts and floating-point expressions such as AVG may be approximate.

## The engine

`engine.mjs` is the port (`inspect`, `query`) and its one adapter, `runtimeEngine`, for the runtime's file-analysis
endpoint: `POST {TOOL_RUNTIME_URL}/mcp/file-analysis`, one JSON-RPC `tools/call` per call (`inspect_table`,
`query_table` with `display: 'none'`), with the runtime's bearer token, `Accept: application/json, text/event-stream`,
no `Origin`, and the identity the runtime requires: `X-Eneo-Tenant-Id` (a UUID this process makes at start),
`X-Eneo-User-Id` (the person as a UUID derived from their id with this process's own key, so the runtime never sees
who they are) and `X-Eneo-File-Origin` (`WORKBENCH_FILE_ORIGIN`). A refusal the runtime gives for the file or the query
(`QUERY_REJECTED`, `INVALID_FILE`, `INGEST_LIMIT`…) is the material's; anything else (`BUSY`, `TIMEOUT`, a refused
download, an HTTP status, no answer within 57 seconds) is the engine failing, answered `unavailable`
(`Räknebordet svarar inte just nu.`). The tests replace the adapter with an engine of their own.

The runtime fetches each file on every call from this connector, by a link of the shape the runtime accepts:
`GET {WORKBENCH_FILE_ORIGIN}/api/v1/files/{id}/original/download/?token=…`. The token is the workbench's own: an expiry
two minutes ahead and an HMAC of the item's id and that expiry with a key of this process's, so a link opens one item
for two minutes and nothing else. The route answers the stored bytes whole with `Content-Length`, no compression and no
ranges, `ETag: "<SHA-256 of the bytes served>"` and 304 to a matching `If-None-Match`, which the runtime sends to use
its cache. Its type is `text/csv`, `text/tab-separated-values` or the spreadsheet type, and the name the runtime is
given is `material.csv`, `material.tsv` or `material.xlsx`, never the person's. Every refusal, a token missing,
altered, expired or made for another item, or an item gone, is the same 404.

The runtime keeps what it has read in its own cache on its tmpfs for `TABULAR_CACHE_TTL_SECONDS`, five minutes in both
compose files: an item the workbench has erased may stay that long there, out of reach of anyone without its link.

## The log

A line holds the workbench's own ids, sizes, counts and durations: `put <id>: 227 bytes taken, 227 stored, 6 rows, 3
columns, read in 686 ms`, `query <id> with 1 joined: 4 columns, 3 rows in 143 ms`, `expired <id>: 183 bytes`,
`engine unavailable (BUSY)`. Never a file's name, a query, a column's name, a cell, a problem's text, the space or the
person.

## Configuration

Read from the environment by `server.mjs` alone (`config.mjs`); a setting missing or wrong stops the start with an
error that names it.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 4057 | The port the service listens on |
| `CLEW_CONNECTOR_SECRET` | required | The transport key shared with Clew, 16 characters or more |
| `CLEW_URL` | required | Clew's base URL, where its public keys are fetched: https, or plain http on a host of the development stack |
| `TOOL_RUNTIME_URL` | required | The runtime's base URL, https or, with the next, plain http |
| `TOOL_RUNTIME_ALLOW_HTTP` | unset | `true` allows a plain http `TOOL_RUNTIME_URL` on a network only the workbench and the runtime share |
| `TOOL_RUNTIME_TOKEN` | required | The runtime's bearer token, 32 characters or more, the same value the runtime is started with |
| `WORKBENCH_FILE_ORIGIN` | required | Where the runtime reaches this service, a scheme, host and port, such as `http://workbench:4057`; the runtime's `TOOL_RUNTIME_FILE_ORIGINS` names the same |
| `WORKBENCH_LIFETIME_MINUTES` | 480 | How long an item lives from its put, 5 minutes to a week |
| `WORKBENCH_PERSON_ITEMS` | 60 | The most items one person holds in all their spaces |
| `WORKBENCH_PERSON_MB` | 200 | The most one person holds in all, in MiB stored |
| `WORKBENCH_TOTAL_MB` | 2048 | The most everyone holds together, in MiB stored; keep it under the directory's room |
| `WORKBENCH_DIRECTORY` | `clew-workbench` in the system's temporary directory (`/workbench` in the image) | Where the bytes are kept |

## Run it

In an installation, `compose.yaml` here runs the workbench beside its own runtime: the runtime is pinned by digest
(another version is another digest on its `image` line), publishes no port, and is on an internal network that only the two share; both run
read-only, without capabilities, with their bytes on a tmpfs.

In the development stack the same pair are the services `workbench` and `tool-runtime` in the compose profile
`workbench`, so a stack started without it has neither:

    sh scripts/compose.sh --profile workbench up -d workbench tool-runtime

`bun run dev:connectors` does not register it, so that the command keeps working for a stack without the profile.
Register it by hand (D23; a draft until `--enable`), and check it: the check puts a CSV of three rows, expects it
listed for its person only, counts its rows with a query, releases it and expects it gone.

    docker exec -w /workspace clew-app-1 sh -c 'bun scripts/connector-add.ts workbench http://workbench:4057 --secret "$CLEW_DEV_CONNECTOR_SECRET" --enable'
    docker exec -w /workspace clew-app-1 sh -c 'bun scripts/connector-check.ts http://workbench:4057 --secret "$CLEW_DEV_CONNECTOR_SECRET" --id workbench'

## Messages a person may read

Refusals carry Swedish messages of at most 200 characters, as the protocol asks: `Filen är tom.`, `Tabellen är tom.`,
`Filen är för stor. Högst 20 MB.`, `Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).`,
`Filen går inte att läsa som en tabell.`, `Tabellen går inte att läsa.`, `Filen är för stor för att läsas som en tabell.`,
`Tabellen har fler än 50 000 rader.`, `Tabellen har fler än 200 kolumner.`,
`Ett samtal får ha högst 20 filer och tabeller. Ta bort något först.`,
`Du har för många filer och tabeller just nu. Ta bort något först.`,
`Du har för mycket arbetsmaterial just nu. Ta bort något först.`, `Räknebordet är fullt just nu. Försök igen senare.`,
`Arbetsmaterialet finns inte.`, `Arbetsboken har inget blad med det namnet.`, `Räknebordet svarar inte just nu.`,
`Ogiltig förfrågan.`, `Förfrågan är för stor.` (a body past 20 MiB, or JSON past a megabyte),
`Ogiltigt behörighetsbevis.`, `Okänd förmåga.` and `Okänd adress.`. A chart's empty category is
`(saknas)`. A `problem` is for the assistant and in the engine's English.

## Tests

`tests/unit/workbench-connector.test.ts` runs the service's handler in process with an engine of the test's own that
downloads every file through the connector's link route, as the runtime does; the runtime adapter against a played
HTTP endpoint; the configuration; and a put over a real socket through the shared listener, as `server.mjs` serves
it. Assertions are signed by a key of the test's own, as the protocol describes a put's, and one read by Clew's own
test authority.

    docker exec -w /workspace clew-app-1 bun test tests/unit/workbench-connector.test.ts

## Licence

The connector is AGPL-3.0, as Clew is ([LICENSE](LICENSE)); it uses only Node. The tool runtime is the Eneo project's,
AGPL-3.0, a separate process in an image of its own ([licence record](../../docs/reference/licences.md)).
