# Settings a connector declares and an administrator fills in

**Date:** 2026-12-08. **Status:** the plan the first slice was built from on 2026-12-08, recorded as
[D167](../decisions/D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md); where the build differs it says so under "As built" at the end. **Asked for by:** Oliver Borgström, after the service desk
connector over POB could not be tried in the test installation without a secret applied by hand and a deployment
written for it.

**The question.** May an administrator state where a connector's source system is and give its key on
Administration › Anslutna system, as they do for a model provider (D24), instead of in the connector's deployment?
It is an open question since 2026-11-14 (`docs/maintainers/open-questions.md`, the row "May a connector declare
settings an administrator fills in…", and D125 beside it). Oliver Borgström's answer on 2026-12-08: yes, the
configuration is made in Anslutna system and the handling stays in the adapter; the first settings are POB's
address and POB's key.

**The short answer.** Yes, as an optional part of the connector protocol: a connector lists the settings it leaves
for the administrator, Clew shows them as a form, keeps them sealed and hands them to the connector, and the
connector alone decides what they mean. What the connector uses to decide whether to trust Clew and the person
stays in its deployment. The first slice is two settings of the service desk connector.

## How it is today

- **Clew knows a connector by three things** (D23): its id, its address and the shared transport secret, in the
  table `connector` (`packages/db/src/schema.ts`), the secret sealed by `sealSecret(value, 'connector:secret:<id>')`
  (`apps/server/src/auth-crypto.ts`, `apps/server/src/connectors/remote.ts`). Nothing in the manifest, the protocol
  or the registry is a setting.
- **A connector learns everything else from its environment**, once, when the process starts. The service desk
  connector reads about fifty variables in `connectors/servicedesk/config.mjs` and refuses to start on one that is
  missing or wrong. With POB as its source, `POB_URL` and one of `POB_API_KEY`, `POB_API_KEY_FILE` or
  `POB_AUTHORIZATION` are required.
- **The pattern for a secret an administrator types exists twice.** A connector's transport secret and a model
  provider's key are both sealed, never returned to the browser, shown as "finns, bytt <when>" and replaced in a
  dialog (`apps/web/src/pages/admin/connector.tsx`, `provider.tsx`). A provider that moves to another host loses its
  key (`keyRemoved` in `apps/server/src/assistant/usecases/models.ts`).
- **Clew can already call a connector with nobody behind the call**: the installation assertion of D119
  (`sub: clew:installation`), which the copied verifier checks (`connectors/*/verification.mjs`).
- **A connector cannot ask Clew for anything on its own.** Its only calls to Clew are the public keys and the
  callback, which needs a grant from a person's call.

## What is proposed

### 1. Which settings may come from Clew, and which may not

The rule that keeps D151 item 3 meaningful: **a setting that a connector uses to decide whether to trust Clew or
the person never comes from Clew.** Otherwise whoever controls Clew could point the connector at keys of their
own.

| Stays in the deployment | May be a setting in Clew |
|---|---|
| `CLEW_URL`, `CLEW_CONNECTOR_SECRET`, the port | The source's address |
| The identity provider's issuer, keys address, audience and account claim (`SERVICEDESK_IDP_*`, `SM_IDP_*`) | The source's credential |
| Which hosts may be reached over plain http | Later: what the source's records mean (case types, labels, field names) |
| Which adapter runs (`SERVICEDESK_SOURCE`, `QLIK_ADAPTER`, `SM_ADAPTER`), in the first slice | Later: the adapter, once a settings change may change the manifest (below) |

The left column is short, the same for every connector of an installation, and holds one secret: the transport
secret, which a person has to type into Clew anyway.

**A deployment may still state a setting itself.** A connector declares only the settings its environment does not
already give. An installation that wants POB's key in its own secret store sets `POB_API_KEY_FILE` as today, and
the form does not ask for it. Nothing that works today stops working.

### 2. The protocol (optional, additive)

`settings` is a new optional field of the manifest (`packages/connectors/src/protocol.ts`; the manifest is closed,
so the field is added there, and the schema and OpenAPI documents are regenerated with `bun run docs:generate`):

```json
"settings": [
  { "key": "pob.url", "kind": "url", "label": "POB:s adress", "description": "Adressen till POB:s API.", "required": true },
  { "key": "pob.key", "kind": "secret", "label": "POB:s nyckel", "belongsTo": "pob.url", "required": true }
]
```

- **Kinds are a closed list**, as view kinds are: `text`, `url` and `secret` to begin with. A new kind is a
  protocol change with a decision. At most 20 settings, keys in the connector's own namespace.
- **A secret names the address it belongs to** (`belongsTo`). When that address changes host, Clew clears the
  secret and asks for it again, the rule a model provider already follows. Without it, someone who may edit the
  address could have the connector send the old key to a host of their choosing.
- **The manifest still carries no value.** It says which settings exist, never what they are.

One new route on the connector, required when `settings` is declared:

| | |
|---|---|
| `POST /clew/settings` | Clew hands over every value at once. Signed with the installation assertion and the transport key, like an installation read. Body `{ revision, values }`. Answer `{ revision, state: "applied" \| "refused", problems: [{ key?, message }] }`, the messages in Swedish since an administrator reads them. |

And one header on every other call from Clew to such a connector: `x-clew-settings-revision`. A connector that
holds another revision, or none because it has just started, answers `428` with the problem `settings-required`;
Clew hands the settings over and sends the call again, once. That one rule covers a restarted connector, a second
replica, and a change made while calls are in flight, without the connector ever calling Clew and without Clew
handing a secret to anything but the address an administrator registered.

- The connector keeps the values in memory only. A restart asks for them again.
- Applying is the connector's: it validates the values, may try them against its source, and answers what is wrong
  per setting. Clew shows the answer and stores it as the connector's health.
- `packages/connectors/src/check.ts` gets a block for `settings`, as each optional feature has: the route refuses a
  person's assertion and a foreign signature, answers `428` on a call before settings, and applies a made-up set.
  The same check runs behind "Testa anslutning" and `scripts/connector-check.ts`.

### 3. Clew's server

- **Storage:** a column `settings jsonb` on `connector` (key to a plain value or a sealed envelope) and
  `settings_revision`. A secret is sealed with the purpose `connector:setting:<id>:<key>`. One migration; the store
  port (`apps/server/src/connectors/model.ts`), both adapters and `tests/connector-store-contract.ts` get the field.
- **Use cases** in `apps/server/src/connectors/usecases/admin.ts`: `readSettings` (the declared settings with their
  plain values, and for a secret only whether one is set and when it changed) and `saveSettings` (version compare,
  the `belongsTo` rule, the audit row `connector.settings` naming the keys that changed and never a value, in the
  same transaction). Behind `admin.connectors` with the step-up every connector mutation has.
- **Routes** in `apps/server/src/routes/admin.ts`: `GET` and `PUT /api/admin/connectors/:id/settings`.
- **Handing over** in `packages/connectors/src/remote.ts`: after a save, when a connector is switched on, when Clew
  starts (the boot read already calls every connector), and on a `428`. The reconciler's fingerprint includes the
  revision, so a second server process picks a change up.
- **Health:** two new states beside `secret-rejected`: `settings-missing` (a required setting has no value) and
  `settings-refused` (the connector answered problems). A connector in either state is not called for people.
- **The settings are declared by the approved manifest** (D144). A connector that starts asking for a new secret is
  an offered manifest an administrator has to approve before any form shows it.

### 4. The administration page

- A tab **Inställningar** on the connector's page, between Översikt and Funktioner, shown when the approved
  manifest declares settings. Astryx only: `FormLayout` with `TextInput` for `text` and `url`; a secret is a row
  "Finns, bytt <tid>" or "Saknas" with the button "Byt", which opens the dialog "Byt nyckel" already written for
  the transport secret. Problems the connector answered are shown at the setting they are about.
- A step **Inställningar** in the dialog "Anslut system", after "Kontroll", when the manifest that was read
  declares settings, so a new connector is set up in one pass.
- The banner on the page says when settings are missing or refused, as it says when the secret is rejected.
- Specs in `tests/a11y/admin.spec.ts`: the tab by keyboard, the secret dialog's focus, the announced result of a
  save, reflow at 320 px.

### 5. The service desk connector, first user

- `config.mjs` stops refusing to start when POB's address or key is missing and the source is POB; it declares
  `pob.url` and `pob.key` for whichever of them the environment does not give.
- `server.mjs` builds the POB client when settings arrive and rebuilds it when they change. Before that, every call
  answers `428`.
- Applying checks the address (https, or a host the deployment allows over http, as today) and makes the start
  check against POB that today only warns in the log; what it finds goes back as problems.
- The manifest does not depend on either setting, so D144 is not involved in the first slice.
- The verifier (`verification.mjs`, one file copied into every connector and held identical by
  `tests/unit/connector-verifier.test.ts`) learns that `/clew/settings` takes the installation assertion.

### 6. Later, in this order, each when something needs it

1. **Other connectors with one address and one credential:** `qlik` (`QLIK_URL`, `QLIK_APP_ID`, `QLIK_TOKEN`),
   `supportmanagement` (`SM_URL`, `SM_MUNICIPALITY_ID`), Eneo (D125). POB and Qlik are the two sources not written
   for Clew that a new kind needs before it is added.
2. **More kinds:** `choice`, `number`, `boolean`. Then the on/off switches of a source can move (`POB_COMMENTS`,
   `POB_ORDERS`).
3. **Settings that change the manifest** (the adapter, `POB_CASE_TYPES`, `POB_FAULT_TYPE`). After applying, Clew
   reads the manifest again and the difference is an offer to approve, which is D144 as it stands. It needs the
   page to say so plainly: "Inställningen är sparad. Systemet erbjuder nu fler funktioner: granska ändringen."
4. **Choices read from the source** (POB's case types and status values, which a probe script lists today): a
   route that answers the options of one setting.
5. **Mappings** (a unit's cost centres, a unit's organisations in POB). Probably not settings at all: the directory
   now carries responsibility numbers as unit identifiers (D148), which is the open question beside this one.

## What it costs and what it changes

- **Clew holds a source's credential.** D151 item 3 says the connector holds it. With this, Clew keeps it sealed
  and hands it over, as it keeps a model provider's key. Somebody who has Clew's database and master key then has
  POB's key too. Two things bound that: whoever controls Clew can already sign a call as any person and so read
  POB through the connector, and an installation that will not accept it states the key in the deployment, which
  stays supported. D151 item 3 is amended in the decision that settles this, not silently.
- **The key travels from Clew to the connector** on the same connection the transport secret travels on in every
  call. Inside one cluster namespace that is plain http today. That is no worse than today's exposure, and it is the
  reason a production installation should have TLS or a network policy between Clew and its connectors.
- **A connector has a new state**, started and waiting for settings. Its health and the page have to say so; a
  silent connector is the failure to avoid.
- **Every connector author gets one more optional feature** to read about. A connector that declares no settings is
  untouched: the field is optional and absent means today's behaviour.

## Order of work

| Step | What | Size |
|---|---|---|
| 1 | The decision record (provisional until tried against POB's test environment, D102), amending D23 and D151 item 3; the open question removed in the same change | small |
| 2 | Protocol: the manifest field, the route, the `428` rule, the generated schema, the check's block, `connectors/hello` or `reference` as the worked example | medium |
| 3 | Server: migration, store and contract case, use cases with audit, routes, handing over, health, unit scenarios | medium |
| 4 | Web: the tab, the step in "Anslut system", the banner, a11y specs | medium |
| 5 | `connectors/servicedesk`: the two settings, the waiting state, applying, its README | small |
| 6 | Documentation: `docs/guides/creating-a-connector.md`, `docs/architecture/connector-administration.md`, `docs/reference/connector-protocol.md`, the status page | small |
| 7 | Tried in the test installation: the service desk deployment with the source set to POB and no key, the address and key typed on the page | small |

Steps 2 to 5 land together, since until the first release a protocol change and the connectors that use it change
in one change (D129).

## Settled before step 1

1. **Clew keeps a source's key sealed**, with the deployment as the alternative for an installation that wants the
   stricter boundary. (Said yes to in conversation on 2026-12-08; it wants to be written into the decision.)
2. **The deployment wins** over the page: a setting the environment gives is not asked for. The other way round,
   the page overriding the deployment, makes it unclear which value is live.
3. **The first kinds are `text`, `url` and `secret`** and nothing else until two sources need more.
4. **The adapter stays a deployment choice** in the first slice (`SERVICEDESK_SOURCE=pob`), and moves when step 3
   of "Later" is taken.

## As built

Steps 1 to 6 were built on 2026-12-08 as [D167](../decisions/D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md)
says. Where the build differs from the plan above:

- **The 428 is answered on the transport key alone.** The plan had the connector verify the assertion first. An
  assertion is taken once, so a call refused with 428 after verification could not be sent again; the connector now
  checks the key and answers without reading the assertion, and Clew signs the second call anew.
- **`applied` may carry problems.** A source that does not answer when the values arrive is not a reason to refuse
  them: the values may be right and the source down. The connector applies them and says what it could not check,
  and the page shows it as a warning at the setting.
- **A refusal holds for a minute.** A connector that refused its settings goes on answering 428, and each hand-over
  made the service desk ask POB with the refused key again. Clew now runs one hand-over at a time for a registration
  and does not repeat a refused one because the connector asked until a minute has passed. Found when the flow was
  tried by hand.
- **The settings columns do not move the policy counter.** Every other change to a connector's row tells each browser
  to read everything again, which also emptied the page the administrator had just saved on. The two columns are
  exempt in the trigger, in the same migration. Found the same way.
- **The worked example is the service desk's own wrapper**, `connectors/servicedesk/settings.mjs`, which the unit
  scenarios put around the `hello` connector's handler; `connectors/hello` declares no settings.
- **Step 7 is done in the development stack only.** The service desk connector was started without POB's address and
  key and tried first with a stand-in answering for POB: missing, refused at the key, applied, handed over again
  after a restart, and the key forgotten when the address moved. Then POB's test environment's address and key were
  typed on the page, and a signed-in person's services were read from it. Nothing is deployed to the test
  installation.
