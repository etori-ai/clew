# communication: a generic internal communication system, as a fixture connector

The municipality's notices and the person's read receipts ("Viktigt nu"), as the development stack and the unit suite
meet them, and two tools, a mailing and a summary, for the tools profile (D166). A kind of system, not a product (D52);
the notices are made up. An independent Node service behind the connector protocol that imports nothing from the rest
of the repository (D21); the shape is [hr](../hr/README.md)'s, with the same files, store, switches and environment
(`PORT` is 4043, `FIXTURE_DB` defaults to `./communication.sqlite`, there is no feed).

Everyone gets the area `important-now`: the notices as a list that says which still need the person's receipt, and one
card per notice that requires a receipt the person has not given. Its figure (D54) is what was published today, or
the sentence "Inget nytt sedan i går." `communication.acknowledge` registers the receipt for
the verified person only (after `FIXTURE_PERSON_MAP`), deduplicated by Clew's operation id and read back through
`communication.lookup` (D45). Receipts are the one record this system keeps about a person.

The card's "Jag har läst" carries `acknowledgement: { publishedAt }` (D112, amended 2026-11-11): it is the person's read
receipt, so Hem lifts the card above its blocks until it is given. The card is the notice (D112, amended 2026-11-12):
its `summary` is the notice's text, a few paragraphs separated by a blank line, which Clew draws first in the work item;
its `reason` says who published it, when, and that a receipt is required; and its one row is the notice itself, with no
detail of its own, so Clew draws no "Rader" for it. A notice the system shows in full ("Ny rutin vid hot och våld", at a
synthetic address on a reserved example domain) also has a read that leads out of Clew, "Läs hela nyheten"
(`communication.open`, `target: 'link'`, answering `{ url }`), which Clew draws after the text.

The same notices are the system's news, the news profile's first source: `communication.news` lists them newest first
with their sender (the department that published them) and, for one the system shows in full, its `link`, which leaves
Clew in a new tab; one without a link opens with its text in Clew through `communication.newsItem`. Clew joins them with
every other news source as `clew.news`, "Nyheter" on Hem and "Alla nyheter". A notice seeded before senders and links
existed carries the system's name and no link until the fixture is reseeded (`bun run fixtures:reset`, or the
service's own state removed).

## Tools (D166)

The connector serves the tools profile, so that Clew's tool page has something real to list, run and read. The
manifest's `tools` names three reads, none offered to the model: `communication.tools` (no input; the listing),
`communication.tool` (`{ tool }`; the declaration) and `communication.toolResult` (`{ run }`; the result). It declares
`documents: true`, and `POST /clew/documents` serves a run's document for `communication.toolResult`. Everyone the
connector serves has both tools, as they have its other reads. Each declaration has a version of its own
(`TOOL_VERSIONS` in `tools.mjs`): the mailing `"1"`, the summary `"2"` since it took a file; bump a tool's when its
form changes.

| Ref | Name | Form | Answer | `model` | `kept` | `personal` |
|---|---|---|---|---|---|---|
| `mailing` | Utskick | Rubrik (`text`), Brödtext (`long-text`), Sista svarsdag (`date`, optional), Mall (`choice`), Kanaler (`choices`), Antal exemplar (`number`, an integer from 1), Mottagarområden (`list`): every kind once, no file slot | A PDF | false | false | false |
| `summary` | Sammanfatta en text | Text (`long-text`), Längd (`choice`: three, five or eight points), and one optional file, Fil att sammanfatta (`text/plain` or `application/pdf`, at most 5 MiB) | Markdown text | true | true | true |

Both are fixtures. The mailing is done within its start: `pdf.mjs` writes a PDF 1.4 by hand, with no library, in
Helvetica and Helvetica-Bold with WinAnsiEncoding, Swedish letters as octal escapes, lines wrapped by the font's widths
and a page added when the letter is longer than one. "Sammanfatta en text" has no model behind it, whatever its
declaration says: it answers the text's first sentences as a list under a heading, and with a file a section of its own,
a text file's first sentences the same way and a PDF acknowledged by its name and size. It stands for a tool with a model in
it, so it is put in a queue: its start answers `running` at once and the run is `done` about eight seconds later
(`summaryMs`), which makes Clew ask for the state. Meanwhile it says how far it has come (D166, amended 2026-12-03),
from the tool clock alone: its time in four parts, first `{ done: 0, of: 3 }` (waiting to start), then
`{ done: 0, of: 3, label: "Läser texten" }`, `{ done: 1, of: 3, label: "Väljer det viktigaste" }` and
`{ done: 2, of: 3, label: "Skriver sammanfattningen" }`, on its start's answer and on every state answer while it is
`running`, and never on `done`. A run whose time has run out by that clock is done when it is next asked about, so a
test that moves the clock sees every step. The mailing says nothing of progress: it is done within its start. A tool
without a model is waited for, at most 8 seconds.

The routes, as D166 items 6 to 11 give them, for the verified person and never the body's `actor`:

- `POST /clew/tools/run` requires `X-Clew-Operation-Id`; the same id gives the same run, and the id with other values
  or from another person is refused as `invalid`. A `version` that is not the declaration's is `invalid` (400) without
  fields and runs nothing. The values are checked against the declaration again, with the same Swedish line per field
  as Clew's own check, and a refusal names them in `error.fields`; a file for a slot the tool does not have, or a
  reference to a file that is not this person's for this tool and slot, or that a start took already, is refused the
  same way. A start takes the files it names: from then on they are the run's.
- `POST /clew/tools/run/state` answers `{ state }`; the result read answers `invalid` while the run is still going.
- `POST /clew/tools/run/release` answers 204. It erases a run that is not kept at once, and leaves a kept one.
- `POST /clew/tools/files` takes one file: its bytes are the body, and its tool, slot, name and media type come from
  the verified assertion's `file` claim alone, which the verifier hands back with the actor. It is checked against the
  slot (`invalid` at the slot for an empty file, one too large or of a type the slot does not take; `not-found` for a
  tool or slot that takes no file), held in memory for that person and tool until a start takes its reference or 15
  minutes pass, and answered `{ file: { ref, size, sha256 } }`. A file's body may be 25 MiB.

Runs are in the process's memory and nowhere else, and are the person's who started them (after `FIXTURE_PERSON_MAP`):
anyone else is answered `not-found`. A run that is not kept is erased when it is released, and at the latest 15 minutes
after it ended, by a sweep before every tool request and every minute in `server.mjs`; its document then answers
`not-found`. Of the mailing's values only the document made from them is held. A kept run stays until the process ends.
An operation id is remembered for a day as a pointer to its run, with nothing of the run in it. The 15 minutes are
measured by `toolClock`, not by the records' `clock`, which the development stack may hold still. A request body may
be 4 MiB, the protocol's bound.

`tests/unit/communication-connector.test.ts` runs it over the protocol with the memory store, and
`tests/unit/communication-tools.test.ts` runs the tools over the connector's HTTP handler.
