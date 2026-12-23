# The assistant and the catalogue

How Clew's assistant, the audience entrances, connected systems, files and Eneo hang together. This page is the
concept and the plan for it. **All six steps have implementations, with Min AI in the ordinary frame and automatic execution disabled**
([D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md),
provisional): each part says what exists today and what is to come. What works in a checkout is in the
[implementation status](../reference/status.md), and that page wins where the two differ. The investigation behind
it is [the review of 2026-12-11](../reviews/2026-12-11-one-assistant-one-catalogue-and-a-plan-to-build-it.md).

## In one paragraph

Clew is the place. The assistant is the person's helper there. Everything a person may open or start is one
catalogue. An entrance sets out a selection of the catalogue for a profession; the assistant reaches the same
catalogue when the person asks. Systems are connected, a workbench computes on files and tables, and Eneo is the
workshop where tools and specialists are made.

An entrance and the assistant use the same catalogue. The person's authority applies to both. The assistant
also follows model restrictions. A person may start a tool whose name or form is withheld from the model.

```mermaid
flowchart TD
  Person["A person"] -->|"clicks"| Entrance["An entrance<br/>a selection for a profession"]
  Person -->|"asks"| Assistant["The assistant<br/>Fråga AI, Min AI"]
  Entrance -->|"sets out"| Catalogue["The catalogue<br/>view, figure, action, tool, assistant, link, page"]
  Assistant -->|"finds, reads, prepares, consults"| Catalogue
  Catalogue -->|"declared by"| Connectors["Connected systems<br/>the connector protocol"]
  Catalogue -->|"tools and specialists from"| Eneo["Eneo, the workshop<br/>a connector it serves itself"]
  Assistant -->|"computes on files and tables"| Workbench["The workbench<br/>a connector of Clew's own"]
  Assistant -->|"sets"| Own["Its own tools<br/>reminders, standing tasks, notes"]
```

## The parts

| Part | What it is for a person | What it is in the system | Today |
|---|---|---|---|
| The assistant | The one they talk to. It reads as them, prepares for them, and does a few harmless things itself | Clew's own turn loop, [`apps/server/src/assistant/`](../../apps/server/src/assistant/) | Reads permitted for the model can be model tools, and over 25 definitions in a step the ones not carried are found with `clew.find` ([below](#keeping-the-models-tool-list-short)). Drafts an action of what stands open, fills in the form of a tool the person then starts ([status](../reference/status/assistant.md#a-prepared-tool-start)), and consults another system's assistant, in the turn where an administrator has allowed it and on the person's yes elsewhere ([status](../reference/status/assistant.md#an-assistant-consulted-in-a-turn)). Computes on table files through the workbench, sets reminders and keeps notes. |
| The catalogue | Everything they may open or start | The seven kinds of an entrance's item, [`entrances.ts`](../../packages/contracts/src/entrances.ts) | The kinds exist for entrances. Beside an entrance the assistant is told about items open to the model. `clew.find` finds reads, tools and standalone actions and warns when the tools listing is incomplete. It finds no page, link or other system's assistant |
| An entrance | A page for a profession where things are set out | [Audience entrances](entrances.md), D178 | Built |
| A connection | A system | The [connector protocol](connector-protocol.md), the one thing Clew speaks outward | Built |
| The workbench | Where a file and long tables are computed on | A connector, [`workbench`](../../connectors/workbench/README.md), with Clew's own instance of the tool runtime, behind the [workbench profile](../reference/connector-protocol.md#the-workbench-profile) | Exists ([status](../reference/status/assistant.md#working-material-and-the-workbench)) |
| The workshop | Where tools, specialists and knowledge are made | Eneo, reached through the connector it serves ([D175](../decisions/D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md)) | Tools are placed and run from an entrance. The assistant fills in a tool's form and never starts one. An assistant is consulted by Clew's assistant and talked to beside a conversation |
| A standing task | Something the assistant does later, or again | A row of the person's own data and its scheduled jobs on the durable engine ([scheduled work](scheduled-work.md)) | Built in step 6: set with `clew.task`, carried out while the person is present |
| Memory | What the assistant keeps about them, which they can read and remove | Notes owned by the person | Built. Turning off new notes leaves existing ones available |

## What the assistant does with each kind

| Kind | The assistant | Who carries it out |
|---|---|---|
| `view`, `figure` | Reads it as the person | The assistant |
| `action` | Fills it in as a draft | The person, in the action dialog. Automatic execution remains disabled (below) |
| `tool` | Prepares the start: the tool opens on its own page with its form filled in | The person presses Starta |
| `assistant` | Says which specialist can answer and sends the person's question, as written and alone: at once where an administrator has let that connection's assistants be consulted without asking, on the person's yes elsewhere. The answer lands in the same conversation, marked as the specialist's | The other system |
| `link`, `page` | Names it and gives the way there | The person |

A tool is never run by the model. What the assistant filled in is kept with the answer that prepared it and nowhere
else (the product owner, 2026-12-11). Of the tools profile a model is
given two things, both in [`packages/connectors/src/index.ts`](../../packages/connectors/src/index.ts): the listing,
through `Registry.toolsForModel` (each tool's system, name and description, from the connectors an administrator has
not closed to the assistant, which are the only ones asked), and one tool's form when the model has chosen the tool,
through `Registry.toolFormForModel` (its fields, the labels of its file slots and the kind of its answer, never its
version). A declaration as the person's page reads it, a start, a status, a result and a file stay refused to it
(`notForModel`).

As built in step 2, the tool does not open beside the conversation: the answer carries a card with the tool's name,
each field the assistant filled in and what is left for the person, and the card opens the tool's own page with the
form filled in, the conversation being that page's way back. The values are kept with the stored answer, so the card
and the filled-in form are the same after a reload; the audit row says which tool and how many fields, never a value
([status](../reference/status/assistant.md#a-prepared-tool-start)).

## Keeping the model's tool list short

Every read a person may call, and that an administrator has not closed to the assistant, is a model tool with its
whole schema (`buildTools` in [`model.ts`](../../apps/server/src/assistant/model.ts)). Before step 1 every step of a
turn carried all of them. That does not scale to an installation with forty systems, and a catalogue of several
hundred tools must cost nothing. Five layers, the cheapest first:

1. **The catalogue is data.** A tool, a specialist, a page and a link are never model tools. Three are enough:
   `clew.find` searches the catalogue, `clew.prepare` prepares a start or an action from it, `clew.consult` asks a
   specialist. Built: `clew.find`, `clew.prepare` for a tool's start (step 2) and for an action that stands by itself
   (step 5; an action of what stands open is drafted with `clew.draftAction`), and `clew.consult` (step 3).
2. **Profiles before new tools.** A system that answers a profile Clew already joins (`clew.search`,
   `clew.errands`, `clew.requests`, `clew.news`) adds none. Built before step 1 (`Registry.tools`).
3. **What is open is active.** Beside an entrance its views and actions are active from the start; beside a thing,
   its source. An entrance is also the assistant's toolbox for that page. Built for the reads of the views on the
   entrance's view shown and for the read of a record that stands open. An entrance's actions are told to the model
   by name and are not model tools.
4. **A short core and an index.** Clew's own reads and the assistant's own tools are always active. Every other
   read is one line in the prompt, and the ones `clew.find` returns are activated for the next step. Built, with one
   line per system rather than per read.
5. **Delegation.** A specialist in Eneo carries its own tools. To Clew it is one call. Built (step 3): one
   `clew.consult` for every specialist, at most two calls in a turn.

**The budget, as built.** [`catalogue.ts`](../../apps/server/src/assistant/catalogue.ts) sets it, `TOOL_BUDGET`: 25
tool definitions in one step. A person whose reads and the turn's own tools (the draft, the person lookup, the
hand-over and the rest) fit within it is handed all of them in every step, as before, and nothing is indexed
(`planTools`). Over it, every step carries the turn's own tools, `clew.find`, and then, for as much room as is left
beside the five reads a search may add (`FOUND_MAX`), the reads of what stands open and after them Clew's own reads
(those of its in-process connectors, marked `own` by `Registry.tools`). Every other read stands in the system prompt
under "Mer som går att hämta": one line per system with its reads' titles, at most 600 characters and then how many
more (`indexLines`). The prompt counts that heading among what other systems said, never as instructions.

**The search.** `clew.find` (`findTool`) takes a few words and searches the indexed reads and the tools of the tools
profile by them (`findInCatalogue`): a word that matches a read's title or a tool's name counts most, then its system
or a read's capability id, then its description. It answers at most five reads and five tools. A read is answered
with its tool name, title, system and description, and is carried by the next step through the generator's per-step
active tools (`stepTools` in [`model.ts`](../../apps/server/src/assistant/model.ts)); the searches of one step
count as one and their reads are merged, at most five together, and a search in a later step that finds reads
replaces them. A tool is answered as data, its name, system and what it is for, and the model is told to say which
fits and that the person starts it. A step in which the search was called is not counted among the turn's four tool steps
(`TOOL_STEPS`), for at most two such steps (`FIND_STEPS`), and the prompt tells the model to search at most twice. The
search is made by Clew itself and does not show as a step in the answer.

**Tools of the tools profile.** The systems that give the person tools to run, and whose tools the administrator lets a
model know of (`Registry.toolsOpenToModel`: the connector's switch and its listing read's own), are named in the index, one line each ("verktyg som personen startar själv"), without asking
them: the assistant's `catalogue` port, `sources` ([`ports.ts`](../../apps/server/src/assistant/ports.ts), bound in
[`functions.ts`](../../apps/server/src/assistant/functions.ts)). Their tools are listed only when a search asks,
as the person, through `catalogue.tools` over `Registry.toolsForModel`; a source that does not answer in time lists
nothing. Such a system puts `clew.find` among the turn's tools even when the reads fit within the budget.

**The measurement.** A turn's `MessageMeta.modelCall` and its audit row carry how many tool definitions its first step
carried (`tools`), how many characters their names, descriptions and input schemas are (`toolChars`) and how many of
the person's reads stood in the index (`indexed`), metadata only ([observability](observability.md#what-a-model-turn-leaves-behind)).

Finding follows reach: `clew.find` answers only what the registry gives this person and has not closed to the
assistant. The reads are those of `Registry.tools`, and a system of tools that is closed to the assistant is not
asked. The search is lexical. It needs no model of its own and depends on no model vendor's own tool search, so it
works with an open-weight model over the OpenAI-compatible protocol. Whether 25 is the right number has not been
measured in an installation, and a search by embeddings waits until the lexical one has been shown not to be enough
([open questions](../maintainers/open-questions.md)). What step 1 built is listed with its tests in the
[implementation status](../reference/status/assistant.md#the-catalogue-as-the-assistant-reads-it).

## A file, and working material

A file is a base function and works without Eneo.

1. The person drops a file in the composer. It is sent to the workbench. The conversation gets **working
   material** with one row: the file's name and how many rows it has.
2. The person asks. The assistant reads the connected systems as the person. An answer too long to hand a model is
   kept in the working material as a table, instead of being cut at a hundred rows as today.
3. The assistant asks questions of the tables (what columns, a filter, a sum, a join) and is handed small results.
   The whole file never enters the model's context.
4. The answer is text, a table and a chart in Clew's own views, with the sources named.
5. Working material expires by itself, and the person can remove it at once.

Clew's database holds a reference that expires, never the file. The audit row carries the file's size and checksum,
never its name or content. An administrator decides per connection whether its answers may be computed on.

As built in step 4: the file is a table (CSV, TSV or Excel). The assistant reaches the working material through
three model tools of Clew's own, `clew.inspect`, `clew.query` and `clew.chart`, which name a table by a short name
and never by its reference; a query is one SELECT in the workbench engine's dialect. The answer's chart is the
workbench's own read drawn by the `series` view, so the conversation read again draws it by reading it again, and a
result table is given in the answer's text, since a query's columns are not known when a view is declared. With the
reference Clew keeps the item's name and row count on the message that brought it, so a conversation read later can
say which file is gone.

### What a later model turn can reuse

A person with the original authority can still read their transcript after deleting a file or a note. The file
name, historical results, receipts and the person's own words can persist there. Deleting the input does not
erase the conversation. A change of unit that changes the authorization version closes the old conversation,
including its material listing. Notes belong to the person across units. Switching off new notes leaves those
already kept available. An upload addressed separately by its space still follows the workbench's person scope.

For new model answers, `MessageMeta.basis` records the references of the material and the ids of the notes
actually listed in the prompt. The [history check](../../apps/server/src/threads/domain.ts) withholds an
answer unless every one of those sources is available in the new prompt. This includes paraphrases and the case
where one source fails to respond. It can withhold an unrelated sentence that shared the same prompt. On older
answers, material steps and note receipts provide partial evidence. Unrecorded dependencies cannot be reconstructed.
This test runs at the start of a turn. It cannot retract data already sent to a model.

## MCP and views another server draws

Clew speaks MCP to nothing. An MCP server that gives an assistant capabilities is registered in Eneo and reaches
Clew inside a specialist or a tool. A source system that speaks MCP gets a connector
([D4](../decisions/D04-foreign-mcp-servers-are-wrapped.md)). An answer is drawn with Clew's closed catalogue of
views. A framed view that another server draws, as MCP Apps have them, is not taken; taking one would be a decision
of its own, against the [content security policy](../decisions/D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md)
and WCAG.

## What the assistant may carry out alone

The [turn runner](../../apps/server/src/assistant/turn.ts) starts with automatic approval disabled. Even with a
decision port and a mandate, only a first prompt without earlier messages, page context, material, personal notes,
reminders, tasks or specialist context can qualify. Starting a read, catalogue lookup, form lookup, consultation
or other data tool forces review for the rest of the turn, including parallel calls. A direct, complete proposal
can still reach the decision port. The turn rechecks its eligibility after saving the conversation, immediately
before calling that port. The production binding remains disabled.

These checks use the source of the information. They do not try to recognize instructions by their wording.
The system prompt asks the model to treat source text as data. It cannot prove the person's intent, guarantee
that generated text describes the result truthfully, or establish that a tool description is trustworthy. An
untrusted input can still influence a draft. Only the server's receipt establishes that an action was approved.

The assistant can read, prepare a draft and manage the person's own reminders, notes and standing tasks.
The person confirms connected actions. A standing task's turn can read and prepare only.

[D180](../decisions/D180-personal-mandates-for-assistant-actions.md) amends D176 item 8. For an undoable
action an administrator can make delegation eligible. Within that boundary the person may delegate once, for
one conversation, for a period or until revoked. Their authority, the rule and the mandate must all hold at
decision and immediately before dispatch. In particular, revoking the mandate stops a queued, unsent action.

The [mandate API](../../apps/server/src/routes/mandates.ts) uses the person's session and CSRF protection.
An administrator chooses the kinds per action. An old `alone: true` without kinds grants no eligibility.
Min AI → Aktivitet lists saved grants, accepts a time window in Stockholm time, a conversation or an ongoing
grant, and offers revocation even for an obsolete rule. An eligible work item's action dialog can also grant
a single request. The server resolves the item version and the answers through the ordinary decision code.
It hashes the resulting [execution intent](../../apps/server/src/modules/executions/usecases.ts) itself.
The model cannot supply a digest or save a grant. A single-request grant also keeps the id of the work item it
was given on (migration `0014`; a grant saved earlier has none). The list names that item by its title, as a link
to its page, only while the person may read it, by the same check as the item's own page; otherwise the row says
the item can no longer be shown. The digest is never shown, and an unreadable item's id is not sent. Whether a choice
already has a grant is read from the current list, so revoking one frees the same choice at once.

The [PostgreSQL adapter](../../apps/server/src/threads/adapters/mandates-postgres.ts) rereads the owner,
authority, registration and rule. It locks matching grants in stable order, samples time after locking, then
prefers an exact request over a conversation, a period and an ongoing grant, in that order. The approval
transaction reserves a single use and records the selected grant and conversation in `assistant_mandate_use`.
Every dispatch checks that binding, including retries. Revocation before the dispatch marker prevents a write.
After the marker the outcome may already be unknown. Read-back can establish the result without sending again.
The [concurrency tests](../../tests/db/assistant-mandates.test.ts) exercise both sides of that boundary.

The running server leaves the automatic decision port and the ledger's activation hook disconnected.
This lets people manage consent without enabling automatic sends. Before activation, verify a real installation's
intent and undo flows for each scope. In particular a saved conversation grant does not override the source
guard on a follow-up, and a one-time grant does not itself enqueue the proposal. The model never gets
`execute` or the decision endpoint as a tool. See
[implementation status](../reference/status/assistant.md#the-assistants-own-tools-and-what-it-carries-out-alone).

## Work in the background

A standing task is set off by a time or by a signal from a connection (a scan or a watch, which already run with no
session). What it must read as the person is read when the person is next present, by
[D103](../decisions/D103-the-session-that-asked-stands-behind-delegated-work.md), and the task says so. The result
arrives as a work item in Att göra. Reading while a person is away is not decided.

**Built** in step 6 (2026-12-12): a task is set off by its time or by a work item a connection raised, and is
carried out as the person only while their most recently active session saw them within fifteen minutes; otherwise
nothing is called and it waits until they next ask for their work. Its turn reads and may prepare, and nothing else
([status](../reference/status/assistant.md#standing-tasks-activity-and-memory-and-min-ais-pages)).

## Where the assistant is met

| Way in | What happens | Today |
|---|---|---|
| The line to ask on Start | A new conversation opens in Min AI | Opens the conversation's page |
| "Fråga AI" on a page | The pane beside the page, which knows what stands open; "Öppna i Min AI" moves it there | Built |
| Min AI | A window of its own: a new conversation, the earlier ones in a column, and the pages Uppdrag, Aktivitet and Minne | The place is named Min AI and has the four pages, inside the ordinary frame; the window and the column are not built |

Placement and return rules are in [interface spaces](../reference/interface-spaces.md).

## Without Eneo

Everything works but tools, specialists and Eneo's knowledge, and where one would stand the page says so
([D172](../decisions/D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md)). Without a
model endpoint the pages work and the assistant is not offered.

## The order it is built in

1. The catalogue as the assistant reads it, with the measurement and the budget for the tool list. **Built**
   (2026-12-11, [status](../reference/status/assistant.md#the-catalogue-as-the-assistant-reads-it)): the measurement,
   the budget and the index, `clew.find` over reads and tools, and an entrance's tools and assistants told to the
   assistant beside it. Left out of it: the search shown as a step in the answer, a search by embeddings, a set of
   questions in Swedish, each with the read it should reach, run against an open-weight model, a measurement of how
   many definitions each development persona is handed, and any change to the interface. Min AI's window is not
   built.
2. A prepared tool start. **Built** (2026-12-11,
   [status](../reference/status/assistant.md#a-prepared-tool-start)): `clew.prepare` reads a tool's form and checks
   what the model fills in, the answer keeps the values and lists them in a card, and the tool's page opens filled in
   with a notice to check it. Left out of it: the tool beside the conversation, an action prepared the same way, a
   run with an open-weight model, and a result that comes back to the conversation.
3. Consulting a specialist. **Built** (2026-12-11,
   [status](../reference/status/assistant.md#an-assistant-consulted-in-a-turn)): `clew.consult` names an assistant and
   the person's message goes to it as written. An administrator's switch per connection decides whether that happens
   in the middle of the turn or after the person's yes; the answer is kept and drawn as the specialist's own, and
   Clew's model gets it as material. Left out of it: anything following the question, a consult where a page or a
   thing stands open, a run with an open-weight model.
4. The workbench and working material. **Built** (2026-12-12,
   [status](../reference/status/assistant.md#working-material-and-the-workbench)): a table file is handed in where
   the question is written and goes to the `workbench` connector; the assistant inspects it, asks one SELECT at a
   time and draws a chart through three tools of its own, and a read too long for the model is kept whole as a table
   where an administrator has let that connection's answers be computed on. Left out of it: files that are not
   tables, the pane beside the transcript, a run with an open-weight model, and a kept table produced by a running
   model (no read in the development stack is long enough).
5. The assistant's own tools, and the rule for acting alone. **Built** (2026-12-12,
   [status](../reference/status/assistant.md#the-assistants-own-tools-and-what-it-carries-out-alone)): the assistant
   sets and removes a reminder and a note and prepares an action that stands by itself. The original automatic
   decision path for undoable actions is disabled pending activation (D180). Left out of it (a standing task and the switch that stops new notes came in step 6): a rule per unit or person or with
   limits, a mechanism against instructions in what is read, and a run with an open-weight model.
6. Standing tasks, activity and memory, with Min AI's pages. **Built** (2026-12-12,
   [status](../reference/status/assistant.md#standing-tasks-activity-and-memory-and-min-ais-pages)): the assistant
   sets a standing task by a time or by a connected system, it is carried out while the person is present and its
   answer comes to Att göra, the person switches off new notes, and Min AI has the pages Uppdrag, Aktivitet and
   Minne. Left out of it: Min AI's own window and the column of earlier conversations, a switch that pauses a task,
   a link from the item to the answer's conversation, a task's turn acting under the rule, and a run with an
   open-weight model.

Each step is shown before the next, changes the status pages in the same change, and is listed with its files and
tests in section 9 of the review.

## What this does not do

No MCP client and no framed view in Clew. No document store. No model access to `execute` or to a tool's run. No
long-lived authority and no reading while a person is away. No editor of a tool in Clew. No search by embeddings
over the catalogue before the lexical one has been shown not to be enough.
