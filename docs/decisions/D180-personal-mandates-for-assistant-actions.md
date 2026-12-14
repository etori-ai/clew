# D180 · A person delegates an action within the administrator's rules, at decision and at dispatch

**Status:** provisional (chosen by the product owner, accepted when an installation has exercised the four kinds of mandate and stopped a queued action after revocation) · **Date:** 2026-12-14 · **Area:** product, identity

**Decision.** By default the person confirms an action in a connected system. Their own authority is the ceiling.
For each eligible, undoable action the administrator chooses which kinds of mandate the person may give. The
person explicitly delegates within those limits. A model's proposal, a source's text and an administrator's
setting cannot grant personal authority.

| Kind | What the person delegates |
|---|---|
| Once | One specific request, including its inputs. Reserve it for one decision. |
| Conversation | The action in one conversation. |
| Period | The action for a specified time interval. |
| Ongoing | The action until revocation or loss of eligibility. |

The server checks the person's authority, the administrator's rule and the personal mandate when deciding and
again immediately before dispatch, including retries. A replacement mandate cannot authorize a previously queued
decision. If delegation no longer holds, stop the unsent action. A person who remains authorized may review the
draft and make a new decision. Without that authority they cannot send it themselves either.

**Why.** A fault report may wait in the queue while the service desk is unavailable. A person who revokes
delegation during that wait expects the report to stay unsent. An administrator enabling a capability cannot
supply that person's consent. An ongoing mandate still requires fresh authority at both checks.

**Implementation boundary.** Automatic approval and dispatch remain disabled in production. Migration 0011
stores grants and the ledger binding. [PostgreSQL tests](../../tests/db/assistant-mandates.test.ts) exercise
both checks with concurrent workers and revocation. A real installation still needs to verify the user flow.
Changing the permitted kinds or disabling and re-enabling the rule currently requires fresh consent. This
conservative implementation choice remains open for product review. The [policy](../../apps/server/src/threads/mandates.ts) can be tested independently of storage.
See [current status](../reference/status/assistant.md#the-assistants-own-tools-and-what-it-carries-out-alone)
and [open questions](../maintainers/open-questions.md#one-assistant-over-one-catalogue-d176).
Standing tasks still only read and prepare. The person still starts tools. The assistant's own notes, tasks
and reminders stay under their existing rules.

**Replaces.** The administrator-only condition for connected actions in
[D176 item 8](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md).
The other eligibility checks, common decision path, execution ledger, audit and undo requirements still apply.
