# D175 · A tool is built and run in Eneo; Clew places it on an entrance and draws it

**Status:** provisional (product owner, 2026-12-02; nothing is built; items 1 and 7 amended 2026-12-11 by [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md): Clew's assistant takes a file, on a workbench of Clew's own behind a connector, and prepares a tool's start; accepted when a person in an installation has opened a tool of Eneo's from an entrance, filled it in and had its result back, as themselves) · **Date:** 2026-12-02 · **Area:** product, integrations

Written on 2026-12-02 under the working number D164. Renumbered D175 on 2026-12-07, when `main` had come to hold
another D164; the number is taken from the index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Amended 2026-12-11 by [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md)** (product owner). Eneo still makes and runs every tool, and nothing below about a
tool changes. Three sentences give way:

- Item 1, "Clew's own assistant is given no file" and "no tool runtime in its stack": a file handed to the assistant
  is a base function that works without Eneo. Clew runs its own instance of the tool runtime behind a connector,
  the workbench, which holds the file for a short time; Clew's database and the model's context hold none of it
  (D176 item 5). Clew still has no editor of a tool, no instructions written in it and no module for documents.
- Item 7, "A file in a conversation goes to an assistant of Eneo's": it goes to the workbench, and Clew's own
  assistant answers. An assistant of Eneo's is consulted when its knowledge is what the question needs (D176 item 3).
- Item 7, "It runs none" stands, and "says which one fits and opens it beside the conversation" grows: the assistant
  also fills in the tool's form, and the person presses Starta. What it filled in is kept nowhere.

Item 6 was replaced on 2026-12-04 by
[D170](D170-a-person-stars-single-things-of-entrances-and-they-stand-on-start.md): "Mina verktyg" is what the person
starred. Item 10 holds for tools; the file is no longer among what such an installation lacks.

**Decision.** Eneo makes and runs everything a model or a template touches. Clew is where it is found, filled in and
where the result is seen, among the rest of a person's work.

1. **Clew makes no tool.** There is no editor of a tool in Clew, no instructions are written in Clew, Clew's own
   assistant is given no file, and Clew has no module for documents and no tool runtime in its stack.
2. **A tool is a published Flow of Eneo's.** The product owner said on 2026-12-02 that Flows come into Eneo very
   shortly and are to be taken as in place. A Flow already declares what a tool needs: a form of several fields,
   files, an answer as text, as a value that follows a schema, or as a PDF or Word file, and steps that fill a
   template with no model in them. That a Flow and not an App is the first source is this record's choice: an App
   takes one input and answers with text. The word a person reads in Clew is "Verktyg".
3. **Eneo reaches Clew as a connector that Eneo serves itself**
   ([D125](D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md) item
   9), and a tool is listed, read and run as the person: the installation's key and assertion say which system
   calls, and the person's own token from the identity provider decides what they may list and run. No service
   account acts for a person.
4. **The connector protocol gets a tools profile**, beside its assistants profile and shaped as that one is: the
   tools the person may run now, what each takes in and gives, a run, and its result. Clew draws the page from that
   declaration with no code for any one tool. Tools are listed per person at the time of asking, as assistants are,
   so a new tool is no change to the manifest. The profile is designed in a record of its own,
   [D166](D166-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md) (provisional).
5. **An editor places a tool on an entrance** as any thing of a connected system is placed. Who may run it is
   decided in Eneo; Clew does not draw it for a reader who may not, and never widens access.
6. **"Mina verktyg" lists the person's own Flows**, from their personal space in Eneo, for that one reader. Nothing
   of them is stored in Clew.
7. **A file in a conversation goes to an assistant of Eneo's**, which answers beside the conversation
   ([D128](D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md)).
   Clew's own assistant knows the tools a person may reach by their descriptions, says which one fits and opens it
   beside the conversation. It runs none.
8. **Guidance is written once, in Clew**, as the pages of an entrance, and Eneo reads the published pages as
   knowledge for the entrance's assistant.
9. **Nothing of a run is kept, in either system.** Clew keeps its audit row, without the run's content. A tool's
   page says that neither what was handed in nor the result is saved, and Eneo is to have a run that keeps that
   promise. Shown that every run of a Flow is stored today, and asked whether the page should say what Eneo keeps
   or Eneo should get such a run, the product owner answered on 2026-12-02: "Körning som inte sparas". Until Eneo
   has it, no tool is offered with that line on its page. Amended 2026-12-03 (product owner): told that Eneo would
   build it as an ordinary run erased when its result has been read, at the latest 15 minutes after it ended, so that
   the content is in Eneo's database until then, the product owner answered "erased after read is fine". The page
   then says that nothing is saved after the answer has been given, not that nothing is ever saved; D166 item 9 says
   how.
10. **An installation without Eneo has no tools**, and says so where one would stand
    ([D172](D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md) item 3). A function
    built into Clew is taken up again when such an installation asks for one.

**What this needs of Eneo.** Read on 2026-12-02 at `origin/develop` (`a0abefb42c`), Flows at
`origin/feat/flows-core-integration` (`25522db418`), and the draft pull request
[eneo-ai/eneo#1438](https://github.com/eneo-ai/eneo/pull/1438), "assistants for other systems, with Eneo served as
a connector", last changed on 2026-11-16. Every item is a change in Eneo and not a workaround in Clew.

*There with Flows, nothing new:* a form of several fields (text, number, date, one choice, several choices, a list);
files per step with their limits; an answer as text, as a value with its JSON Schema, or as PDF and Word files;
steps that fill a template and render a document without a model; a listing across the person's spaces that says
whether they may run each Flow; a published description of what a run takes in (`run-contract`); a Flow made and
published in the personal space.

*There in the draft, to be finished:* Eneo answering the connector protocol from its own backend, with both
credentials, for assistants. The branch is 37 commits behind `develop` and in conflict, its manifest names protocol
3 where the protocol is 1 again
([D129](D129-the-connector-protocol-is-1-and-changes-in-place-until-the-first-release.md)), and its own description
says the calling system's conformance check and the full backend suite were not run.

*New, on top of the draft:*

| # | What | Why it is new |
|---|---|---|
| 1 | The tools profile on the connector routes: list, declaration, start, status, result | The Flow routes exist for Eneo's own clients; the connector routes serve assistants only |
| 2 | A file handed over through the connector, for a run | A Flow takes only files uploaded to that Flow's own step; the connector has no route that takes bytes |
| 3 | A run's document given back through the connector | Eneo gives a signed address to its own clients; Clew reads a document through the protocol's document route ([D79](D79-semantic-views-and-versioned-document-review.md)) |
| 4 | A run that is not kept: neither its input nor its result. Decided by the product owner (item 9). For a Flow with no model in it, one that also answers at once | Every run is queued and stored with its input and result. A person filling in a mailing looks at the document and changes a heading many times. A run purpose `test` is in the code and no route uses it |
| 5 | A file with a question to an assistant | The draft's question carries text and attached text, no file |
| 6 | "Gör till verktyg": a Flow made from a conversation | Not found. An authoring chat edits a Flow that exists |
| 7 | Clew's published pages as knowledge | The crawler signs in with HTTP Basic only. Text can be pushed into a collection today; who pushes, as whom, is not designed |

Not needed for a first tool: status pushed to Clew (a run is polled), Apps and Services through the same profile,
and one listing in Eneo that holds Apps and Flows together.

**What this needs of Clew.**

- The tools profile in `packages/connectors/src/protocol.ts`, with what the protocol lacks today: a field that is a
  number, several choices, a list or a file (an ask is a line, a paragraph, a date, one choice or a meeting time),
  bytes sent to a connector, and a run that is started and then asked about.
- A page type that draws a tool from its declaration: the form, the file, the document in Clew's reader, and a
  structured answer through a view of Clew's closed catalogue
  ([D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md)), so a tool whose answer is findings declares a
  shape Clew knows.
- The entrance, its pages and their editor, which are their own decision when they are built.

**Why.** An honest review on 2026-12-02 found that three parts of the design for entrances were things Eneo has
under other names: a tool with instructions written in Clew was an App, a person's own tools were the personal
space, and a conversation that takes a file was personal chat. Around a file sent to a model Eneo has model
administration, security classifications, a policy for personal chat and a retention period; Clew has an audience
per model. The vision's own test settles it: "Is it a capability a person would want without Clew existing? Then it
belongs in Eneo." Asked to reason afresh, the product owner said: "Eneo är ju också vår produkt så att om vi vill
nyttja eneo mer så är det fine", and answered the direction with "Ja, skriv in riktningen och rita om" and then "Ja
skriv beslutet". The reasoning is section 9 of
[the review](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md).

**Not established.**

- A run that is not kept was settled on 2026-12-03 (item 9 as amended, D166 item 9): the Flow's author decides, Eneo's
  audit holds no content, and the files handed in are erased with the run. It is not built. The canvas's review tool
  says that nothing is saved, which is more than the page may now say.
- How long a first run takes for a person who waits on the page, since a run is queued.
- Which shapes of structured answer Clew draws, beyond findings beside a document.
- How Eneo comes to read Clew's pages (item 8).
- How much work each row of the table is; none was estimated.
- Flows were read on their branch. What changes when they land on `develop` is not known here.

**Replaces.** [D173](D173-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md)
and [D174](D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md), both
withdrawn with this record: Clew is no host to a tool runtime, and
[D4](D04-foreign-mcp-servers-are-wrapped.md) stands as it was written. Narrows
[D172](D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md): the functions built into
Clew of its item 1 and the tool runtime as Clew's component of its item 5 are set aside; the rest of it is what this
record rests on. Sets aside the middle level of making, the tool editor and the personal entrance edited in Clew of
[the system design](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md), whose section 19
says where. `docs/vision.md` holds as written.
