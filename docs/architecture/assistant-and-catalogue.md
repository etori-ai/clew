# The assistant and the catalogue

How Clew's assistant, the audience entrances, connected systems, files and Eneo hang together. This page is the
concept and the plan for it. **It describes a direction that is decided and not built**
([D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md),
provisional): each part says what exists today and what is to come. What works in a checkout is in the
[implementation status](../reference/status.md), and that page wins where the two differ. The investigation behind
it is [the review of 2026-12-11](../reviews/2026-12-11-one-assistant-one-catalogue-and-a-plan-to-build-it.md).

## In one paragraph

Clew is the place. The assistant is the person's helper there. Everything a person may open or start is one
catalogue. An entrance sets out a selection of the catalogue for a profession; the assistant reaches the same
catalogue when the person asks. Systems are connected, a workbench computes on files and tables, and Eneo is the
workshop where tools and specialists are made.

The rule that holds it together: **what an entrance can set out is what the assistant can reach.** There are two
ways in to the same thing, a click and a question.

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
| The assistant | The one they talk to. It reads as them, prepares for them, and does a few harmless things itself | Clew's own turn loop, [`apps/server/src/assistant/`](../../apps/server/src/assistant/) | Reads only: every read the person may call is a model tool. Drafts an action of what stands open. Takes no file, sets no reminder of its own, remembers nothing |
| The catalogue | Everything they may open or start | The seven kinds of an entrance's item, [`entrances.ts`](../../packages/contracts/src/entrances.ts) | The kinds exist for entrances. The assistant is told of views and actions, never of a tool or an assistant |
| An entrance | A page for a profession where things are set out | [Audience entrances](entrances.md), D165 | Built |
| A connection | A system | The [connector protocol](connector-protocol.md), the one thing Clew speaks outward | Built |
| The workbench | Where a file and long tables are computed on | A connector, `workbench`, with Clew's own instance of the tool runtime | Does not exist |
| The workshop | Where tools, specialists and knowledge are made | Eneo, reached through the connector it serves ([D175](../decisions/D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md)) | Tools are placed and run from an entrance; an assistant is talked to beside a conversation |
| A standing task | Something the assistant does later, or again | `timer_intent` and the durable workflows ([scheduled work](scheduled-work.md)) | The timers exist behind "Påminn mig" on a card. The assistant cannot set one |
| Memory | What the assistant keeps about them, which they can read and remove | Notes owned by the person | Does not exist |

## What the assistant does with each kind

| Kind | The assistant | Who carries it out |
|---|---|---|
| `view`, `figure` | Reads it as the person | The assistant |
| `action` | Fills it in as a draft | The person, in the action dialog. The assistant alone only where an administrator has allowed it (below) |
| `tool` | Prepares the start: the tool opens beside the conversation with its form filled in | The person presses Starta |
| `assistant` | Says which specialist can answer and, on the person's yes, sends the question. The answer lands in the same conversation, marked as the specialist's | The other system |
| `link`, `page` | Names it and gives the way there | The person |

A tool is never run by the model, and what the assistant filled in is kept nowhere. The registry refuses a model
every call of the tools profile today (`notForModel` in
[`packages/connectors/src/index.ts`](../../packages/connectors/src/index.ts)); the listing and a declaration are
opened to it, and a start, a status, a result and a file stay refused.

## Keeping the model's tool list short

Today every read a person may call, and that an administrator has not closed to the assistant, is sent to the model
as a tool of its own with its whole schema, in every step (`buildTools` in
[`model.ts`](../../apps/server/src/assistant/model.ts)). That does not scale to an installation with forty systems,
and a catalogue of several hundred tools must cost nothing. Five layers, the cheapest first:

1. **The catalogue is data.** A tool, a specialist, a page and a link are never model tools. Three are enough:
   `clew.find` searches the catalogue, `clew.prepare` prepares a start or an action from it, `clew.consult` asks a
   specialist.
2. **Profiles before new tools.** A system that answers a profile Clew already joins (`clew.search`,
   `clew.errands`, `clew.requests`, `clew.news`) adds none.
3. **What is open is active.** Beside an entrance its views and actions are active from the start; beside a thing,
   its source. An entrance is also the assistant's toolbox for that page.
4. **A short core and an index.** Clew's own reads and the assistant's own tools are always active. Every other
   read is one line in the prompt (name, system, what it answers), and the ones `clew.find` returns are activated
   for the next step.
5. **Delegation.** A specialist in Eneo carries its own tools. To Clew it is one call.

Finding follows reach: `clew.find` answers only what the registry gives this person and has not closed to the
assistant. The search is lexical over names, descriptions and the system's name. None of this may depend on a model
vendor's own tool search; it has to work with an open-weight model over the OpenAI-compatible protocol. The first
thing built is the measurement: how many tools and how many characters of schema a turn carries.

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

## MCP and views another server draws

Clew speaks MCP to nothing. An MCP server that gives an assistant capabilities is registered in Eneo and reaches
Clew inside a specialist or a tool. A source system that speaks MCP gets a connector
([D4](../decisions/D04-foreign-mcp-servers-are-wrapped.md)). An answer is drawn with Clew's closed catalogue of
views. A framed view that another server draws, as MCP Apps have them, is not taken; taking one would be a decision
of its own, against the [content security policy](../decisions/D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md)
and WCAG.

## What the assistant may carry out alone

Three levels: it may read; it may prepare, which is the default; it may carry out alone. Alone, only in its own
data in Clew (a reminder, a standing task, a note, which are the person's), and for an action of a connected system
that the connector has declared can be undone **and** that an administrator has switched on for that action. An
action that is not declared undoable cannot be switched on.

Such an act runs as the person through the same execution ledger as a person's decision. The model is never given
`execute`, and the decision endpoint is never a tool: the server approves the assistant's proposal under the
administrator's rule. The audit row says that the assistant acted, under which rule and in which model turn. The
person sees a receipt with Ångra in the conversation, and the act under Aktivitet.

Until this is built, every write waits for a person, as the [vision](../vision.md) and `CLAUDE.md` say.

## Work in the background

A standing task is set off by a time or by a signal from a connection (a scan or a watch, which already run with no
session). What it must read as the person is read when the person is next present, by
[D103](../decisions/D103-the-session-that-asked-stands-behind-delegated-work.md), and the task says so. The result
arrives as a work item in Att göra. Reading while a person is away is not decided.

## Where the assistant is met

| Way in | What happens | Today |
|---|---|---|
| The line to ask on Start | A new conversation opens in Min AI | Opens the conversation's page |
| "Fråga AI" on a page | The pane beside the page, which knows what stands open; "Öppna i Min AI" moves it there | Built; the button says "Öppna som samtal" |
| Min AI | A window of its own: a new conversation, the earlier ones in a column, and the pages Uppdrag, Aktivitet and Minne | The place is named Samtal and is a register inside the ordinary frame |

Placement and return rules are in [interface spaces](../reference/interface-spaces.md).

## Without Eneo

Everything works but tools, specialists and Eneo's knowledge, and where one would stand the page says so
([D172](../decisions/D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md)). Without a
model endpoint the pages work and the assistant is not offered.

## The order it is built in

1. The catalogue as the assistant reads it, with the measurement and the budget for the tool list.
2. A prepared tool start.
3. Consulting a specialist.
4. The workbench and working material.
5. The assistant's own tools, and the rule for acting alone.
6. Standing tasks, activity and memory, with Min AI's pages.

Each step is shown before the next, changes the status pages in the same change, and is listed with its files and
tests in section 9 of the review.

## What this does not do

No MCP client and no framed view in Clew. No document store. No model access to `execute` or to a tool's run. No
long-lived authority and no reading while a person is away. No editor of a tool in Clew. No search by embeddings
over the catalogue before the lexical one has been shown not to be enough.
