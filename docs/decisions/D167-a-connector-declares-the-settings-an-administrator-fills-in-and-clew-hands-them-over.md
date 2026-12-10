# D167 · A connector declares the settings an administrator fills in, and Clew hands them over

**Status:** provisional (Oliver Borgström, 2026-12-08; built with unit tests on both store adapters and tried by hand in the development stack with the service desk connector waiting for POB's address and key; accepted when a real source has been reached with settings given on the page in an installation outside a developer's machine; the second connector to declare settings is `billing`, 2026-12-09, item 10) · **Date:** 2026-12-08 · **Area:** integrations, platform

**Decision.** A connector may leave where its source system is, and the key to it, for an administrator to give on
Administration › Anslutna system, as a model provider's address and key are given (D24). The connector says which
settings there are; Clew shows them as a form, keeps the values (a secret sealed) and hands them to the connector;
the connector alone decides what they mean and whether they will do. The protocol stays version 1
([D129](D129-the-connector-protocol-is-1-and-changes-in-place-until-the-first-release.md)): every addition is
optional. The plan it was built from is
[the review of 2026-12-08](../reviews/2026-12-08-settings-a-connector-declares-and-an-administrator-fills-in.md).

1. **The manifest declares them.** `settings` is a list of one to twenty (`MAX_SETTINGS`), each a `key` unique in the
   manifest, a `kind`, a `label` and optionally a `description` (both read by the administrator, in the
   installation's language), `required` and `belongsTo` (`ManifestSettingSchema` in
   `packages/connectors/src/protocol.ts`; the loader's rules in `validation.ts`). The kinds are closed at three:
   `text`, `url` and `secret`. A choice, a number, a list or a file is a new kind and a decision of its own.
2. **Clew keeps the values on the connector's row.** `connector.settings` holds each value by key with when it was
   given, a secret sealed with the purpose `connector:setting:<id>:<key>`, and `connector.settings_revision` names
   the set (`packages/db/src/schema.ts`, migration `0006_connector_settings`). A secret never leaves the server
   towards a browser: the page is told that one is saved and when (`ConnectorSettingView`). Saving is the use case
   `saveSettings` in `apps/server/src/connectors/usecases/admin.ts`, behind `admin.connectors`, on the version the
   administrator saw, with the audit row `connector.settings` in the same transaction; the row names the keys that
   changed and never a value. The two columns are exempt from the trigger that moves the installation's policy
   counter: the values decide what a connector answers with, never who may see it.
3. **Clew hands them over on a route of their own.** `POST /clew/settings` carries `{ revision, values }` under the
   transport key and the installation's assertion (the caller `clew:installation`, bound to this path and body, no
   capability; `verifySettingsAssertion` in the connectors' `verification.mjs`). A person's assertion is refused
   there. The connector answers `applied` or `refused`, with `problems` that may each name a setting: on a refusal
   they say why, on `applied` they are warnings about what it could not check (a source that did not answer). The
   connector keeps the values in its process's memory and nowhere else.
4. **A connector that lacks its settings says so, and Clew hands them over by itself.** Every call of Clew's to a
   connector that declares settings names the revision in `X-Clew-Settings-Revision`. A connector holding another
   revision, or none, checks the transport key and answers 428 without reading the assertion; Clew hands the values
   over and sends the call once more, signed anew (`send` and `handOverSettings` in
   `packages/connectors/src/remote.ts`). So a restarted connector, a second replica and another instance of Clew
   need nothing done by hand, and the reconciler registers a connector again when its revision changes. One
   hand-over runs at a time for a registration, and a refused set is not handed over again because the connector
   asked until a minute has passed (`REFUSAL_WAIT_MS`), so a key the source refuses is not sent to it on every
   call. Nothing is handed over while a required setting has no value.
5. **The connector's health says where it stands.** `settings-missing` (a required value is not given) and
   `settings-refused` (the connector refused the set; the detail names the settings, never the connector's words)
   join the health statuses, and the conformance check hands the values over before it checks anything else
   (`packages/connectors/src/check.ts`; `bun scripts/connector-check.ts … --settings <file.json>` from a terminal).
   A connector may be added and kept as a draft before its settings are given.
6. **A secret belongs to an address.** A secret that names a `url` setting in `belongsTo` is forgotten when that
   address is saved on another host, unless the secret is given anew in the same save, and every secret is forgotten
   when the connector's own address moves to another host. The audit row says which were forgotten and that the
   address was why. A key typed for one server is never sent to another.
7. **What decides whom the connector trusts stays in its deployment.** Clew's address, the transport secret, the
   identity provider's issuer and keys, the hosts that may be reached without TLS, the choice of source adapter and
   everything that says who may see what are never settings: a value typed in Clew must not be able to change whom
   the connector believes. A value the deployment gives is not declared, so the deployment wins and the page does not
   show it.
8. **The service desk connector is the first** (`connectors/servicedesk`, amending
   [D151](D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md)
   item 3 in one respect: the connector still holds the source's credential, but may be given it by Clew). With
   `SERVICEDESK_SOURCE=pob` it declares `pob.url` and `pob.key`, each only when `POB_URL` or a credential variable
   is absent, starts without them and answers 428 until they are applied (`settings.mjs`, `server.mjs`). Given them,
   it asks POB once: a refused key refuses the settings at `pob.key`, a POB that does not answer is a warning and the
   settings apply. The fixture source and every other variable are as they were.
9. **The page.** A connector that declares settings has the tab **Inställningar** on its page and a step of the same
   name in "Anslut system" (`apps/web/src/pages/admin/connector-settings.tsx`), built of Astryx's `FormLayout` and
   `TextInput`: one field per setting, a secret's field empty with the words that one is saved, the connector's
   answer at the field it is about, and the save spoken as every administration action is.
10. **The billing connector is the second** (2026-12-09, `connectors/billing`,
    [D143](D143-lop-invoices-are-attested-in-billingpreprocessor-and-clews-audience-holds-who-may.md) item 8). It
    declares the gateway's two addresses and its client id and secret, each only when the environment does not state
    it. Two things differ from the service desk. Its secret is sent to one address and the token bought with it to
    another, so the connector holds the two to one host: `belongsTo` names one address, and the rule keeps item 6 true
    of the token as well. And the connector is built once and reads through a source that answers from the settings
    applied last, so what it remembers of the decisions sent through it lives through a change of settings.

**Why.** An installation should be set up by an administrator in the interface, not by writing a deployment per
source: the service desk connector could not be tried over POB in the test installation without a secret applied by
hand. The form is the connector's own declaration because Clew must not know what a source needs (D1, D22), and the
handling stays in the connector for the same reason: Clew stores and carries, the adapter interprets. Handing over
on demand (428) was chosen over pushing at start or having the connector fetch: a push misses a connector that
restarts, and a fetch would give the connector a credential to read secrets from Clew with. The values travel under
the installation's assertion because no person is behind them and a person must never be able to set them. The trust
anchors stay in the deployment because the alternative lets whoever can type in Clew's page redirect a connector to
an identity provider of their choosing. `belongsTo` is the rule a model provider's key already follows (D24).

**Replaces.** The assumption in
[D23](D23-connectors-are-managed-in-the-database.md) that a connector's row holds its address and transport secret
and nothing else of the integration; D151 item 3 as said in item 8. It settles the question open since 2026-11-14
in [D125](D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md) ("whether
a connector may declare settings…"), which leaves `docs/maintainers/open-questions.md` with this record.

**Not decided here.** Settings an administrator reads back from the connector (a list of POB's case types to choose
from), a kind beyond the three, values that differ per unit, and moving the service desk's unit maps and case
settings from files and variables to the page.
