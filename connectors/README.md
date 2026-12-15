# Connectors in this repository

Every folder here is one connector: an independent service that speaks the
[connector protocol](../docs/reference/connector-protocol.md) and depends on nothing else in the repository. Nothing in
`apps/` or `packages/` imports a connector, except the route that serves the protocol's examples
(`apps/server/src/routes/protocol.ts`). They are here for five different reasons, and this page says which is
which. To write one, start with [Create a connector](../docs/guides/creating-a-connector.md).

All of them use protocol 1. "Reads", "writes" and "proposes" count the capabilities in the manifest (`read`,
`execute`, `propose`); "scan" means the connector can report work that needs a person.

## A real product

| Folder | Id | Source | What it does | Capabilities | Where it runs |
|---|---|---|---|---|---|
| [nextcloud-approval](nextcloud-approval/README.md) | `nextcloud-approval` | Nextcloud | Files waiting for the person's approval in Nextcloud's Approval app. The first connector to a product that was not written for Clew (D101). | 3 reads, 2 writes, scan | Compose service on port 4052 in the `calendar` profile, against the development stack's own Nextcloud. Registered by hand. |
| [moodle](moodle/README.md) | `moodle` | Lärplattformen | The courses a person has completed and when, one course in detail with a link to it, and the badges they hold with their end, from Moodle LMS, read as one service account: a section on the opened person (D97) and the first source of the competence holdings profile (D108), read by the installation itself (D119). | 3 reads, 1 installation read | Compose service `moodle-connector` on port 4053 in the `moodle` profile, against the development stack's own Moodle. Registered by hand. |

## Written for a real system, not yet run against it

The project review of 2026-11-10 found that none of these had met its system. Each README says what is assumed.

| Folder | Id | Source | What it does | Capabilities | Where it runs |
|---|---|---|---|---|---|
| [supportmanagement](supportmanagement/README.md) | `sm` | Ärendesystemet | A person's errands, shown under "Mina ärenden". Acts as the person; the case system decides access (D35, D89). | 2 reads | Its own `compose.yaml`. Not in the development stack. |
| [billing](billing/README.md) | `billing` | Lön och pension | Invoices to attest in BillingPreprocessor, Lön och pension's category by default: one work item named as Draken lists the records, each reviewed as a page before attest, attest and reject written as Draken writes them and read back (D143). Who may attest is the audience. On made-up records by default; the adapter for BillingPreprocessor through the gateway has met no installation, and takes the gateway's address and client credentials from the deployment or as settings an administrator fills in (D167). | 4 reads, 3 writes, scan; with an errand link 5 reads | Its own `compose.yaml`, and the development stack's service `billing` in the `billing` profile. Registered by hand. |
| [qlik](qlik/README.md) | `qlik` | Qlik | Sick leave, economy and HME per unit for managers, aggregates only (D82). Economy and HME are made up by its fixture until their source is settled. | 10 reads | Its own `compose.yaml`, and the development stack's service `qlik` on the fixture, registered by `bun run dev:connectors`. |
| [eneo](eneo/README.md) | `eneo` | Eneo | Eneo's retrieval over the person's knowledge bases as a search source (D14, D26), and the assistants an owner in Eneo made available to other clients, which a person can hand a conversation to (D125). An adapter, to be retired when Eneo serves the protocol itself (D125 item 9). | 4 reads, assistants | Its own `compose.yaml`. Not in the development stack. |

## Part of Clew, served as a connector

A function of Clew's own that D176 puts behind the connector protocol, so that what it holds never enters Clew's
database.

| Folder | Id | Source | What it does | Capabilities | Where it runs |
|---|---|---|---|---|---|
| [workbench](workbench/README.md) | `workbench` | Räknebordet | A person's working material (D176 item 5): a CSV, TSV or Excel file handed to the assistant and a read too long for the model kept as a table, held a few hours in memory and a directory of its own, and asked small questions of in SQL through its own instance of Eneo's tool runtime. Every call is the person's; a restart erases everything. | 5 reads, the put and release routes | Its own `compose.yaml` with the runtime beside it, and the development stack's services `workbench` (port 4057) and `tool-runtime` in the `workbench` profile. Registered by hand. |

## Examples for people who write connectors

| Folder | Id | Source | What it shows | Capabilities | Where it runs |
|---|---|---|---|---|---|
| [hello](hello/README.md) | `hello` | Hello | The smallest complete connector: a manifest, reads, a scan, a figure, a callback, toy receipts and an example assistant (D125). State in memory. | 4 reads, 2 writes, scan, assistants | Its own `compose.yaml`. The guides are written against it. |
| [phonebook](phonebook/README.md) | `phonebook` | Telefonboken | A search source for people and declared views (D26, D38). The worked example of the [directory walkthrough](../docs/guides/example-custom-directory.md). | 5 reads | Its own `compose.yaml`. `bun run docs:check` runs a signed exchange against it. |
| [reference](reference/README.md) | `reference` | Testkälla | Durable writes done properly: operation keys, replay, stale revisions and lookup, on SQLite. A test fixture for the durability suite. | 2 reads, 2 writes, scan | Started by `bun run test:durability`. |

## Fixture systems of the development stack

Generic stand-ins for the systems a municipality has, with synthetic data and no vendor behind them (D52, D61). The
development stack runs each as its own compose service and `bun run dev:connectors` registers them. The unit suite runs
the first seven in process through `tests/fixture-connectors.ts`. `servicedesk` is the one that is more than a fixture
(D151): a product connector whose default source is this fixture and whose first real source is POB.

| Folder | Id | Source | Stands in for | Capabilities | Port |
|---|---|---|---|---|---|
| [hr](hr/README.md) | `hr` | Personalsystemet | Absences, leave requests, delegations, shifts and the rehabilitation routine | 10 reads, 7 writes, 2 proposes, scan | 4040 |
| [finance](finance/README.md) | `finance` | Ekonomisystemet | Invoices to review and budget figures | 11 reads, 3 writes, scan | 4041 |
| [incidents](incidents/README.md) | `incidents` | Avvikelsesystemet | Deviations and incidents | 2 reads, 2 writes, scan | 4042 |
| [communication](communication/README.md) | `communication` | Kommunikation | Notices with read receipts ("Viktigt nu"), the same notices as news (the news profile, D112), and two tools for the tools profile (D179): "Utskick", answered at once with a PDF and not kept, and "Sammanfatta en text", queued, answered in Markdown and kept | 8 reads, 1 write, scan, tools, documents | 4043 |
| [timesheet](timesheet/README.md) | `timesheet` | Tidrapporteringen | Time reporting and staffing | 2 reads, 2 writes, 1 propose | 4044 |
| [payroll](payroll/README.md) | `payroll` | Lönesystemet | Payroll figures; Clew never writes here | 2 reads, 1 propose | 4046 |
| [servicedesk](servicedesk/README.md) | `servicedesk` | IT-servicedesken | The IT service desk, one connector whose source is an adapter (D151). On the fixture, its default: what a person ordered or reported and waits for, the first source of the requests profile (D123); the errands a handler at the desk has, in the errand profile (D35, D89); a fault report the assistant prepares and the person sends; a comment on one's own request from its page, the first action about a record (D137); an order for oneself or a direct report; the equipment registered to a person. With `SERVICEDESK_SOURCE=pob` its source is POB, which takes one key, so the connector validates the person's token itself and decides which records are the person's: what a person holds and what a manager's units pay for, with prices; orders to the desk to end or move services when the installation turns them on; and, when it names the case types, what a person reported and what a handler has, and the fault report as a case in POB when it says what a reported fault becomes. The service reads and a person's reported cases have run against a POB test environment; the orders and the fault report have been sent to no POB | 10 reads, 3 writes, 1 propose, scan; over POB 8 reads, with orders 11 reads and 2 writes, with cases 4 more reads and scan, with the fault report 1 more read, 1 write and 1 propose | 4054 |
| [intranet](intranet/README.md) | `intranet` | Intranätet | The content system that lists the shared header's places (D88) | 1 read, header | 4049 |
| [appraisals](appraisals/README.md) | `appraisals` | Samtalssystemet | A third-party system that answers the talks profile instead of Clew's own module (D96) | 4 reads | 4051, registered but not enabled |

## Generated manifests

`bun run docs:generate` writes a complete manifest for `hello`, `phonebook`, the seven fixture systems, `appraisals` and
`moodle` to [docs/generated](../docs/generated/README.md). The other connectors are not in that list.

## Adding a folder here

A new connector gets a row in the section it belongs to, in the same change. A fixture never carries a vendor's name
(D52). A connector for a real system says in its README what has and has not been run against that system.
