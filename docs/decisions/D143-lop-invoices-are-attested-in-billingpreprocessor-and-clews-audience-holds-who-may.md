# D143 · Lön och pension's invoices are attested in BillingPreprocessor through a connector of their own, and Clew's audience holds who may

**Status:** proposed (2026-11-24; the connector is built on made-up records and has met neither BillingPreprocessor nor the gateway; provisional once the product owner and Lön och pension have chosen the rule in item 3, accepted once one attest has gone through the test gateway and been read back) · **Date:** 2026-11-24 · **Area:** integrations, identity

**Decision.** A person who attests Lön och pension's invoices in Draken can attest them in Clew too.

1. **The connector is to BillingPreprocessor.** Draken's Lön och pension lists the billing records of the category
   `SALARY_AND_PENSION` in BillingPreprocessor and attests one by changing its status. SupportManagement only holds a
   tag on the errand that points at the record, and Raindance receives a record only after it is attested, on its
   `transferDate`. So the record and its decision live in BillingPreprocessor, and the connector `billing`
   (`connectors/billing/`) talks to it. Per D35, it is one connector per system. It does not extend `sm`, and it
   does not reach Raindance.
2. **The decision is written as Draken writes it.** Attest sets `status: APPROVED`. Reject sets `REJECTED`. Each sets
   `approvedBy` to the person's name, and attest also sets the invoice's `ourReference` to that name. The connector
   reads the record right before the `PUT`, because the API replaces the whole record and has no version to send, and
   sends it shaped as Draken shapes it (`satisfyApi`): the fields a person may set, without the id, the dates, the
   totals and an internal record's recipient, which the API refuses. It reads the record back after the write. A write whose answer is missing is `unknown` and is not sent again, and
   `billing.lookup` settles it from the record (D45). The undo, `billing.reopen`, puts the record back
   to `NEW` with the reference it had, within ten minutes and only while the record has not left for Raindance.
   BillingPreprocessor's code was read on 2026-12-09 (`main` at `054ecbe7`, version 4.6): the API takes a record
   back to `NEW`, since an update sets the status it is sent, with no rule for which status may follow which. It
   sets `approvedBy` and the time of the attest only the first time a record is attested and never clears them, so a
   record attested by one person, put back, and attested by another keeps the first person's name there. That is
   the API's, and the same when a decision is changed in Draken ("Ändra beslut", "Inget beslut"), so the undo is kept
   (taken out on 2026-12-09 over this and put back on 2026-12-10). Clew's audit rows hold who decided each time,
   `ourReference` is written at every attest, and `approvedBy` does not reach the invoice file.
3. **Who may attest is Clew's audience, the same rule as Draken's.** Draken lets the role `draken_superadmin` attest.
   That role comes from one AD group (`SUPERADMIN_GROUP`) and is checked in Draken's own backend. BillingPreprocessor
   is called with Draken's client credential, so as far as is known it checks no person. The connector does the same
   with its own gateway credential, so it cannot tell who may attest either. The connector's audience on
   Administration › Anslutna system is therefore set to that group, provisioned into Clew. Clew checks it on every
   call, so a person who has left the group by the time a decision is sent is refused (`authority-revoked`). The
   connector's capabilities have no role scope (`scope: {}`). The rule is Draken's, carried over. Whether one group
   for every record is the right attest rule is for Lön och pension and the economy side to decide, not Clew.
4. **The person is named to the source.** Every call carries `X-Sent-By: type=adAccount; <userName>` as Draken sends
   it, with the SCIM `userName` from the actor. A person provisioned without a user name reads nothing and decides
   nothing.
5. **One work item, with what Draken's list shows of each record.** The scan gives everyone in the audience the same
   card, "Attestera n fakturor". It is a shared queue, as in Draken: one person's decision takes the record off the
   others' cards at their next scan. A row is named as Draken's attest list names a record. The label is the cost type
   and the amount. The detail is the manager who ordered it (`extraParameters.referenceName`, which Draken calls
   "Chef"), the customer by name, the first invoice row as "antal × á-pris" with any further row by its text, and the
   errand number. The manager's name is the only name stored in Clew, as a work item's text. It is a manager's name in
   their role, and Draken shows it in its list. Nothing in the connector is offered to the model (`model: false`).
   These are outgoing internal invoices, not supplier invoices, so they are not joined with other invoices in a shared
   profile. Att göra already lists them beside every other system's work.
6. **Each record is reviewed before it is attested.** Attest is the work item's review one at a time (D70): each
   record is drawn as one page by `billing.preview` (cost type, customer, manager, errand, dates, rows with their
   coding, the sum), and the write happens once at the end with the records the person approved. Reject stays one
   press on the chosen rows, with a question first.
7. **A customer is named from Draken's own table.** BillingPreprocessor answers a customer number only. Draken names
   it from a table in its own code for each year (`invoiceData-<year>.ts`). The connector takes the same table as
   configuration (`BILLING_CUSTOMERS`, per type, since internal and external numbers overlap), so it has to be updated
   when Draken's is. A number the table does not hold is shown as "Kundnummer n". The table is the installation's
   and is not in this repository.
8. **Where the gateway is, and the credential it is called with, may be given in Clew** (2026-12-09, by
   [D167](D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md)). Each of
   BillingPreprocessor's address, the gateway's token address, the client id and the client secret that the
   deployment does not state is a setting an administrator fills in (`connectors/billing/gateway.mjs`:
   `billing.url`, `billing.tokenUrl`, `billing.clientId`, `billing.clientSecret`). The adapter, the municipality id
   and the category stay the deployment's, since they say whose records are read (D167 item 7). An address typed in
   Clew is https; plain http to the connector's own machine is the deployment's to state. Handed the values, the
   connector asks the gateway for a token once. What the gateway says about the values refuses them at the field it
   is about: credentials it does not take, an application that may not use the client credentials grant, an address
   that answers without a token. A gateway that does not answer, or answers with an error of its own, is a warning.
   BillingPreprocessor itself is not asked, since every call to it names a person. The secret
   belongs to the token address, and the token it buys is kept to the same host: when either address is a setting the
   two must share a host, and a secret the deployment states is sent only to a token address the deployment states.
   So nobody who can type on Clew's page can have the credential, or a token bought with it, sent to a host of their
   choosing. The credential is meant to be the connector's own, an application in the gateway subscribed to
   BillingPreprocessor alone: the application is all the gateway knows the caller by, since `X-Sent-By` is only said.

**Why.** Lön och pension asked to attest from Clew as well as from Draken (2026-11-24). Reading Draken
(`web-app-draken-public`, `billing.controller.ts`, `authorization.service.ts`) showed where the decision lives and
who may make it.

**Open.**

- Does BillingPreprocessor use `X-Sent-By` for anything but its log? If it checks the person, item 3 can lean on it.
- Which version of BillingPreprocessor the gateway serves. The connector calls 4.5, which takes any update of any
  record. 4.6 (`main` since 2026-11-09) answers 405 to a change of a record that is `INVOICED` or whose transfer date
  is reached, which the connector reads as a refusal; a record still `NEW` on its transfer date can then not be
  attested at all, and whether that is meant is the API's team's to say.
- Which gateway application the connector gets (one of its own, item 8), and on which environment it is tried first.
- Whether the gateway's token address and its APIs are on one host in every environment, as item 8 takes them to be
  when the addresses are given in Clew.
- What `REJECTED` means for the errand in Draken afterwards.
- Where the customer table should come from in the long run: Draken's code, a shared configuration, or an API that
  names a customer number.
- Draken lets the attester correct a record before attesting it. Clew does not (D80 could, for up to 12 fields);
  whether Lön och pension wants it is not asked yet.
