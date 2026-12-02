# Entrances against Eneo: do they fill different purposes? · 2026-12-02

Asked by the product owner on 2026-12-02: an honest review of how the entrances stand to Eneo, its assistants and the
rest. Do they fill different purposes?

Method: Eneo was read at `origin/develop` (`df2df4a`, 2026-12-01) by a delegated reading of its guides, its backend
models and its newer web app, and three of the facts this review leans on most were then checked in the source: how
Eneo describes an App, how it describes its catalogue, and that an App has one input. Flows were read earlier at
`origin/feat/flows-core-integration`; they are not on `develop`. The design compared is the one in
[the system design](2026-12-02-a-system-design-for-entrances-of-connected-systems.md) and on the canvas.

Not verified: nothing in Eneo was run. Whether Eneo has a way to turn a conversation into an App was not found and
was not searched for exhaustively. Eneo's own plans beyond its decision records are not known here.

The product owner chose a direction the same day. It is section 9, and it goes further than the assessment of
section 7.

## 1. The answer

It depends on which part, and the parts fall in three groups.

- **The entrance itself fills a purpose Eneo does not.** A page per profession, written guidance, and the views,
  figures and actions of an organisation's other systems have no counterpart in Eneo. The reading found no landing
  page there, no start page, and nothing composed by department, role or profession.
- **The document functions share an engine and differ in use.** That line was drawn and confirmed on 2026-12-01.
- **Three things added on 2026-12-02 do not fill a different purpose.** A tool with instructions written in Clew, a
  person's own tools, and a conversation that takes a file for a review are each something Eneo has today under
  another name. The difference is where they are met, not what they are for.

The clearest evidence for the third group is Eneo's own sentence for an App: "An app turns a recurring task into a
form: upload a file or enter some text and get a finished result." The tool "Granska hyresavtal" of board 31 is a
file, the person's instructions, and a result in text.

## 2. What Eneo offers a person today

| In Eneo | What it is | How a person meets it |
|---|---|---|
| A space | Personal, shared or the organisation's; roles admin, editor, viewer | The side navigation; a shared space is seen by its members |
| An assistant | Instructions, a model, knowledge (collections, websites, document libraries), MCP servers, Functions, Skills, other assistants as specialists, a guardrail, a retention period | In its space, when published. "Assistants" lists "every assistant and app you have access to, grouped by space" |
| An App | A prompt and one input: a text, a text file, an image or audio. A run is one model call, queued, and stored under Results for the person who ran it | In its space and in the same list |
| Personal chat | The landing page after sign-in. Attachments (PDF, Word, Excel, text and more), and Functions: web search, images, "Ask a file", "Create a file" (Word, PDF, a filled Word template, Excel), charts, compute | Always there, governed by an administrator's policy |
| Personal space | Private assistants, apps and collections that cannot be published; a person's own Skills | "Personal" |
| Skills | Versioned instructions for an assistant, an App or personal chat; an organisation catalogue that only administrators publish to | Attached by builders |
| Templates | A gallery of assistant and app templates for builders, behind a setting that is off by default | When building |
| A marketplace of packages between municipalities | Planned; its decision record says the marketplace remains gated | Not there |

Eneo describes itself as "an open-source AI platform for Swedish public sector organizations": "Deploy governed AI
assistants in infrastructure you control, with audit logging, access controls, and support for your approved AI
providers."

## 3. Part by part

| Part of the design | Nearest in Eneo | Same purpose? |
|---|---|---|
| An entrance: a page per profession, kept by its department | A space, and the list of what a person has access to | **No.** A space groups what was built in it, for its members. An entrance groups what a profession needs, from every system, for everyone in an audience |
| Guidance pages from blocks | Nothing. Knowledge in Eneo is read by an assistant, not by a person | **No**, but the same text may end up in both (section 6) |
| Views, figures and actions of connected systems, placed by an editor | Nothing | **No.** This is Clew's own ground |
| A card that leads to an assistant of Eneo's | The assistant | **Complementary.** Clew is where it is found, Eneo is what it is |
| A tool that is a form and a document | "Create a file" in a conversation, which fills a Word template | **The same engine, a different use**: a fixed form everyone fills the same way, against something asked for in a conversation |
| A tool with instructions written in Clew | An App | **Yes.** What differs: Clew's may take several inputs, keeps no run, and stands on an entrance. Eneo's has one input, keeps its runs, and stands in a space |
| "Mina verktyg" | The personal space, with private apps and a person's own Skills | **Yes** |
| A conversation that takes a file for a review | Personal chat with attachments and "Ask a file", on the same tool runtime | **Yes** |
| "Gör till verktyg" from a conversation | Nothing found | New to both. It belongs with whichever product has the conversation |
| The assistant opens a tool beside the conversation | Nothing | **No.** It is about Clew's own things |
| An entrance handed from one municipality to another | The planned marketplace of packages | **Adjacent.** An entrance whose tools carry instructions would carry what those packages carry |

## 4. What separates them where they overlap, and what does not

- **Where it is met.** In Eneo a thing is met in a space, by its members. In Clew it is met on the page of a
  profession, beside the rest of the work. That is true and worth something, and it is a difference of place, not of
  purpose.
- **Governance, which runs against Clew.** Around a file sent to a model Eneo has model administration, security
  classifications on models and spaces, three gates for every Function (the space, the assistant, the person's
  role), an administrator's policy for personal chat with an enforced prompt and an attachment mode, a guardrail, a
  retention period, and an organisation catalogue that only administrators publish to. Clew has an audience per
  model and an entrance's editors. A contract handed to a tool in Clew passes none of Eneo's gates unless the model
  endpoint Clew uses is Eneo's. Clew's own decision on owned domains says that no free text reaches a model "until
  the installation's rule for classification-gated inference is settled"
  ([D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md) item 7),
  and that rule is not settled.
- **The vision's own test.** "Is it a capability a person would want without Clew existing? Then it belongs in
  Eneo." Reviewing a lease is that. And among what Clew is not: "Not an AI platform. Clew has no knowledge bases, no
  document ingestion, no assistant builder". A tool with instructions is a small assistant builder.
- **The reason for the overlap is a real one.**
  [D161](../decisions/D161-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md) says the base
  of an installation runs without Eneo. A municipality without Eneo that wants a manager to review a contract gets
  it only if Clew can do it. If that is the purpose, the overlap is deliberate, and is to be said as such, not
  explained away.

## 5. What a person will ask

"Where do I make it?" A manager who reviews leases every month can today make an App in their personal space in
Eneo. With the design they can also make a tool in "Mina verktyg" in Clew. The two are found in different places,
governed by different rules, and do not know of each other. An organisation that runs both has to tell its people
which to use, and the design does not say.

## 6. The same text in two places

Decided by nobody, and following from two choices that are each sound: guidance pages are written in Clew, and an
entrance's own assistant, with its knowledge, is kept in Eneo. The assistant that answers questions about the guide
then answers from a copy of what the pages say. Eneo can read websites as knowledge, so the way out is that Clew's
published pages are the source and Eneo reads them; it is not designed.

## 7. Three ways to stand

| | What it means | What it costs |
|---|---|---|
| **A. Keep it, and bound it** | A tool with instructions in Clew is deliberately the small one: a few inputs, the person's own words, text out. It has no knowledge and no choice of model, and reaches others only through an entrance's editors. Anything more is an assistant or an App of Eneo's, placed on the entrance | The overlap stays, inside a fence. The fence has to be written into the vision, and the rule for what may be sent to a model has to be settled before a file is |
| **B. One store where Eneo is** | Where Eneo is installed, the instructions are kept there, made through its connector; without Eneo they are kept in Clew | No second place where both run. Two ways to build everything, and gaps in Eneo to close first: an App has one input, and nothing lists what a person may use for another caller. The product owner said on 2026-12-02 that such a tool is made in Clew alone, so this is listed for completeness |
| **C. Pull back** | Clew's conversation takes no file for a review of the moment and a tool has no instructions. Such things are Eneo's, placed on an entrance | The cleanest line. An installation without Eneo offers no review by AI at all |

**The assessment.** The entrance stands on its own, and nothing in this review weakens it. The three overlapping
parts are defensible only as A: small on purpose, with the bounds written down and the governance settled. Without
those two they become a second Eneo with fewer safeguards, which is the one outcome both products lose by. Where
Eneo is installed, making it the endpoint Clew's assistant uses puts its model administration and classifications
in front of every tool in Clew, which the vision already allows.

## 8. What followed for the documents on this branch, before the direction

Written with the review, and overtaken by section 9 the same day.

- Section 17 of the system design said that a tool made from a conversation is made in Clew. This review added what
  that costs.
- The vision's "Not an AI platform" and its test for future cases were contradicted by boards 31 to 35 as they then
  stood.

## 9. The direction chosen

Shown this review, the product owner asked on 2026-12-02 to reason afresh: "Eneo är ju också vår produkt så att om
vi vill nyttja eneo mer så är det fine. Bortse från tidigare beslut vi tagit och hjälp mig resonera fram en väg
framåt." The direction below was put to them and answered with "Ja, skriv in riktningen och rita om." It is none of
section 7's three as written: it is C, taken further, since it also moves the document functions that section 1
counted as a different use.

**The rule.** Eneo makes and runs everything a model or a template touches. Clew is where it is found, filled in
and where the result is seen, among the rest of a person's work.

| | Eneo | Clew |
|---|---|---|
| A tool (a form and a document, a file and findings, instructions and text) | Built, kept, governed and run | Placed on an entrance by its editors; its form, its file and its result drawn from what Eneo's connector declares |
| A person's own tools | Made and kept in the person's own space | Listed for that one reader as "Mina verktyg" |
| A question about a file | Answered by an assistant of Eneo's, under its rules for models and documents | Handed over from Clew's conversation and shown beside it, as another system's assistant already is ([D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md), [D128](../decisions/D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md)) |
| Turning what was just done into a tool | Offered by Eneo's assistant, saved in Eneo | Nothing; the tool then shows under "Mina verktyg" |
| Guidance | Read as knowledge by the entrance's assistant | Written once, as pages of an entrance |
| Entrances, pages, views, figures and actions of other systems | Nothing | Clew's own ground, as section 3 found |
| Clew's own assistant | Its model endpoint, where Eneo is installed | About Clew's things: what waits, what is open, which tool does what. It reads no file |

**What falls away from the design.**

- The editor of a tool in Clew, with its parts, its fields read out of a template and its instructions (the canvas's
  boards 8, 24 to 28 and 31, removed).
- Instructions written in Clew, and a file given to Clew's own assistant.
- A module of Clew's own for documents, and the tool runtime as a container of Clew's stack.
- A personal entrance that a person edits in Clew, and with it the question of what Clew erases when a person
  leaves: nothing of theirs is stored in Clew.

**What stays.** The entrance as a record of views, sections and items that point at what connected systems declare;
guidance pages from blocks, and their editor on Astryx's template; the page a tool is drawn on; the route by which
an action is started from an entrance; the word "Verktyg".

**What it costs.**

- An installation without Eneo has entrances, guidance, connected systems and Clew's own assistant, and no tools.
  That agrees with what the product owner said of
  [D14](../decisions/D14-clew-stands-alone-eneo-enhances.md) earlier the same day, that the base runs without Eneo
  and Eneo is where the superpowers come from, and it is narrower than
  [D161](../decisions/D161-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md) wrote it
  down: a PDF from a template is no longer in the base. It is taken up again when an installation without Eneo asks.
- Every tool waits for Eneo: for Flows on its main branch, for the draft that serves Eneo as a connector, and for
  what is new on top of it.
- A person who makes a tool leaves Clew to do it. The canvas draws that as a button that opens Eneo.

**What Eneo has to deliver.** First written from the reading of section 2, and corrected the same day after the
product owner said that Flows come into Eneo very shortly and are to be taken as in place, asked whether new APIs
are needed, and pointed at a draft pull request. Eneo's API was then read for exactly this: `origin/develop`
(`a0abefb42c`), Flows at `origin/feat/flows-core-integration` (`25522db418`), by a delegated reading whose central
facts were checked in the source, and the draft,
[eneo-ai/eneo#1438](https://github.com/eneo-ai/eneo/pull/1438). The first list said that several fields, an answer
in a fixed shape and a form over a document function were missing. That is true of an App and not of a Flow.

- **There with Flows.** A form of several fields; files per step; an answer as text, as a value with a JSON Schema,
  or as a PDF or Word file; steps that fill a template with no model; a listing across the person's spaces that
  says whether they may run each; a published description of what a run takes in; a Flow made and published in the
  personal space.
- **There in the draft, to be finished.** Eneo answers Clew's connector protocol from its own backend, for
  assistants, and every call carries the calling system's key and assertion and the person's own token from the
  identity provider. That is the mechanism a tool run as the person needs, so the draft is the place to continue.
  It is 37 commits behind `develop` and in conflict, and names protocol 3 where the protocol is 1 again.
- **New.** Seven things, in the table of
  [D164](../decisions/D164-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md): the
  tools profile on the connector routes; a file handed over through the connector; a run's document given back
  through it; a run that answers at once and is not kept; a file with a question to an assistant; a Flow made from
  a conversation; Clew's pages as knowledge.

The one that touches what a person is told is the fourth. Every run of a Flow is queued and stored with its input
and its result. The canvas's review tool says "Sparas: Varken avtalet eller granskningen", which is not true of
Eneo as it stands. Asked whether the page should say what Eneo keeps or Eneo should get a run that is not kept, the
product owner answered on 2026-12-02: "Körning som inte sparas". The page stays as drawn, and the run is Eneo's to
build.

**What Clew has to build.** The entrance and its pages, as the system design has them. A page type that draws a
tool from a declaration: fields, a file, a document in the reader, findings. The connector protocol does not say
enough for that today: an ask is a line, a paragraph, a date, one choice or a meeting time, no route sends bytes to
a connector, and nothing is started and then asked about. It needs a tools profile, beside the assistants profile.

**A possible order.** The entrance in its narrow form first, with items of connected systems and assistants of
Eneo's, which needs nothing new from Eneo. Guidance pages next. Tools when Eneo serves the tools profile, with the mailing as the first, since it has no model in it.

**What it does to the records on this branch.** Stated in each of them, with this date.

- [The system design](2026-12-02-a-system-design-for-entrances-of-connected-systems.md): the first two of its three
  levels of making become one written in Clew (entrances and pages) and one built in Eneo; the tool half of its
  editors, its stress test and the personal entrance of its last section are set aside. Its section 19 says where.
- [D161](../decisions/D161-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md): the
  functions built into Clew and the tool runtime as Clew's own component are set aside. The rest holds, and is what
  this direction rests on.
- [D162](../decisions/D162-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md)
  and [D163](../decisions/D163-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md)
  are withdrawn, at the product owner's word the same day. Nothing of either was built; this section is their
  closing note.
- The vision's "Not an AI platform" and its test, "Is it a capability a person would want without Clew existing?
  Then it belongs in Eneo", hold again as written.
- The direction is
  [D164](../decisions/D164-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md),
  provisional.

**Not verified.** That Eneo can deliver each of the seven; how much work each is; what changes in Flows when they
land on `develop`; whether a declaration can carry
enough for Clew to draw every tool without code for that tool.
