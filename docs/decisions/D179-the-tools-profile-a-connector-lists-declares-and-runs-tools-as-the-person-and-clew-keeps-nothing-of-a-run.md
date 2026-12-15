# D179 · The tools profile: a connector lists, declares and runs tools as the person, and Clew keeps nothing of a run

**Status:** provisional (product owner, 2026-12-03: "yes, set it to provisional"; drafted the same day from the proposal of the session that builds Eneo's side, which accepted it as drafted, with its notes written into items 3, 5, 8 and 9; nothing is built in Clew or in Eneo; amended 2026-12-11 by [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md): a tool's listing and declaration may be read for the model, a run never; accepted when a tool of a real installation has been listed, run and read through it) · **Date:** 2026-12-03 · **Area:** integrations

Written on 2026-12-03 under the working number D166, since `entrances-step-1` already held D164 (now D175) and D165
(now D178). Renumbered D179 on 2026-12-13, when `main` had come to hold another D166; the number is taken from the
index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Amended 2026-12-11 by [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md).** Clew's assistant prepares a tool's start (D176 item 3), so two of the profile's three
reads are opened to it and the rest stay shut:

- The listing and a tool's declaration may be read when the answer goes to a model: the assistant finds a tool by
  its name and description and fills in its form from the declared fields. Item 6's "is given no declaration's
  values" gives way to that; "starts none, reads no result" stands. A connection an administrator has closed
  to the assistant lists nothing to it.
- A start, a status, a result, a release and a file's bytes stay refused to a model, as built
  (`notForModel` in `packages/connectors/src/index.ts`). The person presses Starta on the tool's page.
- What the assistant filled in is handed to the page and kept nowhere: not in the conversation's stored turns and
  not in an audit row, whose only row for a tool is still the start, without values (item 9).

Built 2026-12-11 (D176 steps 1 and 2): the listing reaches a model through `Registry.toolsForModel`, and one tool's
form, without its version, through `Registry.toolFormForModel`, each only where an administrator has not closed the
connector or the read to the assistant.

**Changed 2026-12-11 (product owner, having tried step 2 the same day).** The third point above no longer holds as
written. What the assistant filled in is kept with the answer that prepared it, in the conversation's stored turn: a
person who returns to a conversation must see what was filled in, and the answer must open the form filled in after
a reload ("om man återvänder till en gammal chatt vill man kunna se vad som skickades"). The audit row is unchanged:
which tool and how many fields, never a value. Item 9 itself stands: nothing of a run is kept in Clew. What is kept
is what the assistant filled in, not what the person sent; whether a start should say what it was sent with is
among the [open questions](../maintainers/open-questions.md).

The workbench's file route is a route of its own beside item 11's and is designed in the step that builds it.

**Context.** [D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md) item 4
gives the connector protocol a tools profile and leaves its design to a record of its own. This is that record. The
protocol today cannot carry a tool: an ask is a line, a paragraph, a date, one choice of at most eight or a meeting
time, an action has at most six of them and every value is a string of at most 4000 characters; nothing sends bytes
to a connector; and a write is one call that is answered within ten seconds. An action is also the wrong vehicle for
a run, because Clew writes the values a person gave into the action's intent and its audit row, and D175 item 9 says
nothing of a run is kept.

The session that builds Eneo's side proposed the profile on 2026-12-03 (its file
`clew-tools-profile-handover-2026-12-03.md`, in Eneo's repository). This record takes that proposal, with the bounds
and the points it left to Clew settled as below. The profile is vendor neutral: any connector may declare it, and
Eneo is its first.

**Decision.**

1. **A manifest declares the profile with a root field `tools`**, beside `assistants` and shaped as that one is:
   `tools: { list, describe, result }`, each naming one of the manifest's own read capabilities. Tools are listed per
   person at the time of asking, so a tool published or withdrawn in the source is no change to the manifest and
   needs no new approval ([D144](D144-a-connectors-manifest-goes-live-only-when-an-administrator-approves-it.md)).
   Who may call the `list` read is who has tools: its scope, an administrator's switch on it and the connector's
   audience decide. A manifest whose tools can answer a document also declares `documents: true`. A manifest without
   `tools` is untouched.
2. **The three reads go through `POST /clew/capabilities/{name}` as the person**, as every read does, and none of
   them carries a `callback` grant.

   | Read | Input | Answers |
   |---|---|---|
   | `list` | none | `tools[]`, at most 100: `ref`, `name`, `description?`, `personal`, `model`, `kept` |
   | `describe` | `{ tool }` | The declaration: `ref`, `version`, `name`, `description?`, `model`, `kept`, `fields[]`, `files[]`, `answer` |
   | `result` | `{ run }` | One of `{ text }`, `{ value }` or a `DocumentBundle` ([D79](D79-semantic-views-and-versioned-document-review.md)) |

   `personal` says the tool is the person's own and not shared with them, which is what "Mina verktyg" lists (D175
   item 6). `model` says some step of the tool calls a model. `kept` says whether the source keeps the run (item 9).
   `version` names the published version a declaration describes. A tool placed on an entrance is checked with
   `describe`, never by looking for it in `list`, so a person with more tools than a listing holds still reaches
   every one that is placed.
3. **A form is declared in fields of seven kinds**, each with a `name`, a Swedish `label`, an optional `help` line and
   `required`:

   | Kind | The value sent | Bounds |
   |---|---|---|
   | `text` | A string | At most 4000 characters |
   | `long-text` | A string | At most 20 000 characters |
   | `date` | A string, `YYYY-MM-DD` | |
   | `number` | A JSON number | Optional `minimum`, `maximum`, and `integer` |
   | `choice` | One of the declared option values | 2 to 50 options |
   | `choices` | An array of declared option values | 2 to 50 options |
   | `list` | An array of strings | At most 50 entries of at most 400 characters |

   A declaration holds at most 30 fields. These bounds are the profile's own: the bounds of an ask (six, eight
   options, 4000 characters) stay as they are for actions. A source does not list a tool whose form goes over them,
   and Clew refuses a declaration that does. There are no fields that depend on another field's value and no
   prefilled values in this version; a field's answer is checked by Clew against its declaration before a run is
   started, and by the source again. A source whose form does not tell a line from a paragraph declares `long-text`.
4. **A file is declared as a slot**: a `name`, a Swedish `label`, `required`, how many files it takes (at most 10),
   the largest size of one, and the media types it accepts. A declaration holds at most 5 slots.
5. **An answer is declared as one of three kinds**: `{ kind: "text" }`, which Clew draws as Markdown, as it draws an
   assistant's answer, with no format declared; `{ kind: "document", mediaTypes }` with PDF
   and Word only, or `{ kind: "value", view, schema }` where `view` is `detail` (an object of plain values) or `table`
   (a list of such objects). Clew's view catalogue is closed
   ([D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md)): a source offers a tool with a value as its
   answer only when the value fits one of those two views, and any other shape waits for a decision that adds a view.
6. **A run has routes of its own and is not an `execute`.** They are served by the connector, called as the person,
   and each carries an assertion bound to its path and body as every request's is
   ([D117](D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)).

   | Route | Body | Answers |
   |---|---|---|
   | `POST /clew/tools/run` | `{ actor, run: { tool, version, values, files? } }` | `{ run, state }`, with the `result` when the run ended within the wait |
   | `POST /clew/tools/run/state` | `{ actor, run }` | `{ state, code? }` |
   | `POST /clew/tools/run/release` | `{ actor, run }` | Nothing |
   | `POST /clew/tools/files` | The file's bytes | `{ file: { ref, size, sha256 } }` |

   A start has no approval step: the person who presses the button is the decision, and nothing but a person's press
   starts a run. Clew's model starts none, reads no result and is given no declaration's values; it knows the tools a
   person may reach by their names and descriptions and can say which one fits (D175 item 7).
7. **A start is safe to repeat and refuses a stale form.** It carries `X-Clew-Operation-Id`, with the same id in the
   assertion's `operationId` claim, and the same id gives the same run. It sends back the `version` it drew the form
   from; when the tool has been published again since, the source answers `invalid` and runs nothing, and Clew reads
   the declaration again and says that the tool has changed. A refusal of the values may name the fields it is about,
   each with a Swedish line, which Clew draws at the field.
8. **A run is `running`, `done` or `failed`**, and `failed` carries one of the protocol's error codes (`invalid`,
   `denied`, `unavailable`, `unknown`). A source's queue is `running` and a cancelled run is `failed`. A start waits
   at most 8 seconds for the run to end, inside Clew's limit of 10, so a short tool with no model in it is answered in
   one call. Otherwise Clew asks for the state, no more often than every 2 seconds and for at most 10 minutes from the
   start, and then says that the tool did not answer. A run that outlives those 10 minutes goes on in the source and its
   result is not shown later; when it is not kept it is erased unread. A run is asked about, read and released only by the person who
   started it; anyone else is answered `not-found`. There is no cancel in this version.
9. **Nothing of a run is kept in Clew, and a run the source marks `kept: false` is erased there once its result has
   been read.** This is how D175 item 9 is kept, as the product owner settled on 2026-12-03 ("erased after read is
   fine"):
   - Whether a tool's runs are kept is the tool's own property, set by its author in the source and part of its
     published version. A caller cannot choose it per run.
   - For a run that is not kept, the source erases the values, every step's result, the result's files and the files
     handed in when Clew releases the run, and at the latest 15 minutes after it ended. Its own audit keeps who, which
     tool and version, when and the outcome, with no content.
   - Clew sends `release` when a text or a value has reached the person's browser, and for documents when the person
     leaves the result or starts the tool again. A run nobody releases is caught by the source's 15 minutes, which
     run from `done` and not from the last read: a document left open for longer answers `not-found` when it is
     fetched again, and the page then says that the result is erased, which is not an error. Clew sends no `release`
     for a kept run.
   - The page of such a tool says that what was handed in and the result are not saved after the answer has been
     given, and where the answer is a document, that it is erased when the person leaves the page and at the latest
     after 15 minutes. It does not say that nothing is ever saved: until the release the content is in the source's database, and
     in a backup taken in those minutes. The page of a kept tool says that the run is saved in the source, by its
     name.
   - Clew's audit row for a start holds who, the connector, the tool, its version, the run and how it ended. It holds
     no value, no file name and nothing of the result. No value, file or result is written to Clew's database, a
     cache, a log line, a trace or a metric, and none is part of a conversation's history.
10. **A document comes back through the document route that exists** (D79): the `result` read answers a
    `DocumentBundle` whose `ref` is the run, with one document per file, and Clew fetches the bytes through
    `POST /clew/documents`, which reads the metadata again as the same read. At most 25 MiB each, as for every
    document. A result must therefore stay readable from `done` until the release.
11. **A file's bytes are the body of `POST /clew/tools/files`**, not base64 in JSON, since a body is bounded at 4 MiB
    and a slot allows more. The assertion's `body` claim is the SHA-256 of the bytes, as for any body, and a `file`
    claim names the tool, the slot, the file's name and its media type, which the connector takes from the assertion
    and nowhere else. At most 25 MiB, and Clew waits 60 seconds for this route. Clew checks the size and the type
    against the slot before it sends and stores none of the bytes. It holds them in memory while they are sent
    (amended 2026-12-03, when the profile was built: the assertion carries the digest of the body and is signed
    before the body goes, so the bytes cannot be passed on as they arrive). The reference that
    comes back holds for the same person and tool, in one start, and the source erases a file no run took.
12. **The profile is checked like the rest of the protocol.** Reading a manifest refuses a `tools` field that names
    anything but three of the manifest's own reads; `bun scripts/connector-check.ts` gets cases for the listing, a
    declaration over the bounds, a start that is repeated, a stale version, another person's run and a released run
    that answers `not-found`; and the published schema and the guide for a connector's author describe it.

**Shapes fixed when the profile was built** (2026-12-03, `packages/contracts/src/tools.ts`, which is what binds):
a slot's bounds are `maxFiles`, `maxBytes` and `mediaTypes`; `files` in a start is an object of file references by
slot; a start's answer carries `result` when it is `done` and a `code` when it is `failed`; a refusal is the
protocol's error with optional `fields`; a release answers any 2xx. All three reads are `model: false`, and none of
the run's routes carries a `callback` grant. Bounds this record did not give: a name 120 characters, a description
400, a label 200, an option's value 200, a file's name 255, a text answer 100 000, and a value at most 50 properties
with ASCII names, 500 rows and 20 000 characters in a cell.

**Amended after the step's review** (2026-12-03, an independent review of the first build; each is in the contract and
the conformance check):

- Item 5: a `value` answer's schema is a closed list of keywords, and Clew never compiles a source's schema. At the top
  `type`, `properties`, `required`, `title`, `description`; for a table `type`, `items`, `maxItems` (at most 500),
  `title`, `description`; in a property `type` (`string`, `number`, `integer` or `boolean`), `title`, `description`.
  No nesting. A property that is not required may be absent or `null`. A declaration with any other keyword is
  refused. The review showed that a pattern in such a schema could hold Clew's server for good.
- Item 6: the three reads are reached only through Clew's tools entry points. To a person's own call, a view,
  another connector's `uses`, a callback and the model they answer as a name nobody registered.
- Item 7: the same operation id gives the same run only for the same person, the same tool and the same values. Any
  other repeat is refused and never carries the run or its result.
- Item 8: a run that is still going when the person leaves the page, or when Clew's 10 minutes have passed, is
  released then, so that a run that is not kept is erased sooner.
- Item 9: a start writes two audit rows, `tool.sent` before anything leaves Clew, without which nothing is sent, and
  `tool.ended` with the run and how it ended. A started run whose answer Clew cannot pass on is released by the
  server when it is not kept, since the person will never read it. A release writes no row: it changes nothing in
  Clew, and the source audits what it erases.
- Item 10: a document is held to PDF and Word and to the media types its declaration names, also when it is fetched.
- Item 11: the example verifier that every connector carries digests a body's bytes, not text read from them, and
  hands over the `file` claim, which is required on the file route and refused on every other.
- A tool with a required file slot is drawn without its form until a file can be handed in: Clew says that it needs a
  file. One with only optional slots runs without.

**Amended 2026-12-03 (product owner, after the first run of a tool of Eneo's: "Ja bygg det"): a running run may say
how far it has come.** A state answer, and a start's answer, may carry `progress` while the state is `running`:
`{ done, of, label? }`, with `of` from 1 to 50, `done` from 0 to `of`, and `label` the author's own name of the step
now running, plain text of at most 120 characters. It is never anything of the run's content: no value, no file's name
and nothing a model wrote. A source that cannot say sends none, and `done: 0` without a label is a run waiting to
start. Clew draws it as one line and a progress indicator, says a new step politely and not more often than every few
seconds, and keeps none of it. A list of a tool's steps with a state each is not taken: one line is what a person who
waits needs, and a list would draw the inside of the source's tool in Clew. Clew's 10 minutes are unchanged.

**Built in this order.** The reads, the start, the state and the release, with a text and a document as answers: what
the first tool, a mailing with no model in it, needs. Then the route for a file and a value as an answer, with the
second tool. Items 4, 5's `value` and 11 are decided here so that the first step is not built in a shape the second
has to change.

**Why.** A root field that names reads follows the assistants profile, which has shown that a listing per person
needs no manifest change and that the read's scope, switch and audience are enough to say who has the thing. A run is
kept apart from an action because the two promise opposite things: an action is approved, recorded with its values
and can be explained afterwards, and a run is one person's own press whose content is to leave no trace. The bounds
of a form are set from what a real form holds and not from what an approval card can draw. Erasing on a signal from
Clew, with a limit behind it, keeps one executor in the source and covers tools with a model in them, which a run
that is never written down could not.

**Not established.**

- Whether two views are enough for a tool whose answer is findings beside a document, which the canvas draws.
- The page that draws a tool, its address, whether it can be reloaded while a run is going, "Mina verktyg" and tools
  beside a conversation: each is its own change, and none is decided here.
- How long a first run takes for a person who waits; Eneo measures it with the mailing.
- Whether an installation needs to forbid tools that are kept, or tools with a model in them, on an entrance.

**Changes.** Settles D175 item 4 and the first two bullets of what D175 needs of Clew, and is how its item 9 is kept.
The asks of [D112](D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) item
10 are unchanged.
