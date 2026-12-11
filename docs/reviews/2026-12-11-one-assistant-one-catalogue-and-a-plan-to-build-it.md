# One assistant, one catalogue, two ways in: the assistant, entrances, Eneo and files, and a plan to build it · 2026-12-11

Asked by the product owner on 2026-12-11: the work on entrances is to be taken up again, and the picture of how
Clew's own assistant relates to Eneo, to MCP servers and to MCP Apps "sprawls". Wanted: one concept that covers the
needs technically and can be explained to a semi-technical person, and a plan to reach it. The scenario to hold it
against: a person at the finance department drops a CSV file and asks a question that needs three connected systems
and Clew's own data. The ambition named: a helper inside the start page that helps with all sorts of things and sets
reminders, of the kind a model vendor recently showed as an always-on assistant.

This is the investigation and the direction the product owner chose in the same session. The decision record
is [D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md), written on 2026-12-11 after the product owner had answered the boards; nothing in it
is built. The parts are drawn on the canvas "Clew · en hjälpreda, en
katalog, två vägar in" (https://claude.ai/artifact/1gxHue9iwq4gBLpdSbB7QC): five maps of how the parts hang together
and thirteen boards of how a person meets them, rendered from the application's own components by the renderer in
`.claude/canvas-apps` (the boards' source is `app/boards/MinAI.tsx`, `MinAISidor.tsx`, `HemAI.tsx`, `IngangAI.tsx`
and `AdminAI.tsx` there).

Method: the code was read on the branch `entrances-step-3` (`ede692a8`) by three delegated readings (the assistant's
turn, the entrances module with its tools profile, and Eneo's checkout with its connector and tool runtime), and a
fourth that argued against the first draft. The central facts were then checked in the source: how the model's tool
set is built, what the registry refuses a model, where a timer is made, and what an entrance item may be. The running
application was read in a browser for its pages as they stand, and the reference prototype's start page and its "Min
AI" were read the same way.

Not verified: nothing was built or run. How many model tools one person is handed today was counted in the
connectors' declarations (about fifty in the development stack), not measured per person. That the set of active
tools can grow between the steps of one turn was not tried. The boards are pictures of components with sample data:
no route, state or test stands behind them, none was read with a screen reader, and one of them (the answer) was
compared with its render as a static artboard; none was opened in the canvas itself.

Drawing the boards settled three things that were open. Astryx's composer takes a file: `ChatComposerInput` has
`onFiles` for a dropped or pasted file, the composer's `headerActions` holds the button that attaches one, and
`ChatComposerDrawer` shows it until the question is sent. Min AI's window needs nothing written by hand: the band is
the shared header's nested `Theme` over a `Section`, its four pages are `TopNavItem`s, and the conversations' column
is a `SideNav` in `AppShell`'s `sideNav` slot, which the shell moves into its own drawer on a phone. And a new
conversation is the `ai-chat-landing` template, the greeting and the box in one centred measure.

## 1. In short

- **The assistant is a reader today.** It is handed every read the person may make as a model tool, proposes through
  a few tools of Clew's own, and writes nothing by itself. It takes no file, remembers nothing between conversations
  and cannot set a reminder by being asked.
- **An entrance's tools never reach the conversation.** The registry refuses a model every call to the tools profile,
  and the assistant asked beside an entrance is not told which tools stand on it.
- **The decisions pull apart.** One says the assistant is given no file, one that the model does the work, one that
  another system's assistant is talked to in a panel of its own with nothing coming back, and the question of MCP has
  been decided and withdrawn three times.
- **The concept that ties it together:** Clew is the place, the assistant is the person's helper there, and
  everything a person may use is one catalogue. An entrance sets out a selection of the catalogue for a profession;
  the helper reaches the same catalogue when it is asked. Connected systems are connectors, a workbench computes on
  files and tables, and Eneo is the workshop where tools and specialists are made.
- **The rule that joins entrances and the conversation:** what an entrance can set out is exactly what the helper can
  reach. Two ways in to the same thing: press it, or ask for it.

## 2. What the code does today

**The turn.** `answerTurn` (`apps/server/src/assistant/index.ts`) runs the model path through `createGenerator`
(`apps/server/src/assistant/model.ts`): at most four tool steps and a fifth without tools, inside sixty seconds. The
tool set (`buildTools`) is every read capability in the person's scope that is open to the model, each with its full
input schema, and Clew's own tools beside them: a draft of a work item's action, a prepared move or cancellation, a
person lookup and the handover to another system's assistant. What the model is handed of a read is bounded to a
hundred rows. One card is shown per answer.

**What it cannot do.** There is no upload. "Remind me" has a button on a card and a per-thread reminder of at most
thirty days, and no tool the model can call. There is no memory across conversations. An `execute` declared for the
model is refused when a connector is loaded, so nothing the assistant proposes runs without the human decision
endpoint ([D104](../decisions/D104-the-model-does-the-work-a-floor-holds-without-it-and-the-assistant-may-act-alone-within-limits.md)
is recorded and not built).

**Timers.** The machinery for later and recurring work exists: `timer_intent` and the durable workflows for a
reminder, a scheduled job, a watched job and an obligation (`apps/server/src/dbos/workflows.ts`). What is missing is
that the assistant may create one, without a card, beyond thirty days, and recurring.

**Entrances.** An item is one of seven closed kinds (`ENTRANCE_ITEM_KINDS` in `packages/contracts/src/entrances.ts`):
view, figure, action, tool, assistant, link, page. A tool is a published Flow of Eneo's that Clew places and draws
([D175](../decisions/D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md),
[D166](../decisions/D166-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)).
The registry's calls to the tools profile throw for a model's context, and what the assistant is told of an open
entrance (`shownOfReading`) leaves tools and assistants out.

**Eneo.** Eneo hosts assistants, Flows, spaces and MCP servers, and has a tool runtime of its own: a separate service
that analyses tables, computes, draws charts and creates files, and reads a file only through a signed link from the
address it is configured with. Eneo's connector answers the assistants and the tools profile; a question handed to an
Eneo assistant carries no file.

## 3. Where it pulls apart

| Subject | One record says | Another says |
| --- | --- | --- |
| Files | D175 item 1: Clew's own assistant is given no file | The finance scenario needs a file in the conversation |
| Who does the work | D104: the model is the main way and may act alone within limits | D08: every action works without the model; nothing of D104 is built |
| Other assistants | D128: talked to beside the conversation, the box only goes to Clew, nothing comes back | A helper that asks a specialist needs the answer in the same conversation |
| MCP | D04: a foreign MCP server is wrapped by a connector | D81, D173 and D174 each took MCP into Clew and were withdrawn |
| Words | "Verktyg" means a Flow on an entrance | It also means a model tool, a view in the menu, an item of "Mina verktyg" and a switch in the prototype's composer |

The records: [D04](../decisions/D04-foreign-mcp-servers-are-wrapped.md),
[D08](../decisions/D08-every-action-works-without-the-model.md),
[D128](../decisions/D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md),
[D81](../decisions/D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md),
[D173](../decisions/D173-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md),
[D174](../decisions/D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md).

## 4. The concept

| Part | What it is to a person | Technically |
| --- | --- | --- |
| The helper ("Fråga AI") | The only one a person talks to. It reads as the person, prepares for them, and does the harmless by itself | Clew's own turn loop |
| The catalogue | Everything the person may open or start | The entrance's seven kinds of item |
| An entrance | A page for a profession where things of the catalogue are set out | [D165](../decisions/D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md), unchanged |
| A connection | A system | The connector protocol, the only thing Clew speaks outward |
| The workbench | Where files and tables are computed on | An instance of the tool runtime of Clew's own, behind a connector |
| The workshop (Eneo) | Where tools, specialists, knowledge and MCP servers are made | Eneo's own connector; Eneo is the MCP host, Clew is not |
| A standing task | Something the helper does later or again | The timers that exist, made by the helper |
| Memory | What the helper remembers of the person, visible and removable | New |

**How the conversation relates to the rest.**

- An assistant of Eneo's is **consulted**: the answer streams into the same conversation, marked with whose it is.
  The panel of D128 stays for a person who wants to talk to a named assistant directly.
- A Flow of Eneo's is **prepared**: the form filled in, the person presses Starta. The helper never runs one.
- Clew speaks MCP with nothing. An MCP server with AI capabilities lives in Eneo; a source system that speaks MCP gets
  a connector, as D04 says.
- Clew draws a result with its own views. The door left open: a result may later get one more kind, a framed view of
  an MCP App, by a decision of its own that answers the content security policy, the view catalogue and accessibility.
- A file lies on the workbench, never in Clew's database and never in the model's context. Clew holds a reference
  that expires.
- Without Eneo everything works except Flows, specialists and Eneo's knowledge, file analysis included
  ([D172](../decisions/D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md)).

## 5. The scenario

1. The person drops the file in the question box. It is streamed to the workbench, and the conversation gets a
   working set of one row: the file's name and how many rows it has.
2. They ask. The helper reads the three systems as the person, in one step. A read of more than a hundred rows is
   kept as a table of the working set instead of being cut for the model.
3. The helper asks questions of the tables and sees only small results, never the whole file.
4. The answer is text, a table and a chart in Clew's own views, with the sources named. The working set expires.

## 6. Where the helper stands: Min AI, the question line and the pane

The product owner, 2026-12-11: the place "Samtal" is named **Min AI**; earlier conversations can be moved between
there; a question in the question line on Start begins a conversation in Min AI; on other pages the assistant is the
pane beside the page ([D141](../decisions/D141-the-assistant-is-asked-beside-every-page-through-one-button-and-one-pane-of-the-page-frame.md),
[D138](../decisions/D138-the-corners-fraga-ai-opens-the-assistants-pane-a-card-in-the-shells-column.md)).

Min AI follows the reference prototype as read on 2026-12-11: a window of its own without the ordinary navigation,
with a way back to the start page; the person's conversations in a column of their own, grouped by when, each
removable; answers marked as the assistant's, with a way to copy one. Chosen beside it: Min AI has four parts,
Samtal, Uppdrag, Aktivitet and Minne, so the helper's standing tasks, what it did by itself and what it remembers
have one home.

This changes three earlier choices, which get dated notes:
[D130](../decisions/D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md) item 20 (the
prototype's Min AI "is not taken"),
[D112](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) item 7
("Min AI has no surface of its own") and
[D116](../decisions/D116-start-and-the-row-under-it-are-clews.md) (the prototype's names for the row were left).

Read in the prototype and not taken a stand on: the switches for model tools in its composer, the suggestion buttons
under an empty question box, and the shortcut on its start page that answers a known question without a model by
opening the tool it names. The last fits the catalogue: a question that hits a catalogue name can open the thing.

## 7. Keeping the tool list small

The product owner, 2026-12-11: the assistant must not be flooded with tool definitions; some kind of discovery is
needed. Today every open read goes to the model as a tool with its schema in every step. Two things already hold the
list down: scope, and the profiles, where one composite read stands for a read per system.

Five layers, cheapest first. None may depend on a vendor's own tool search: it has to work with an open model over the
OpenAI-compatible protocol.

1. **The catalogue is data, not tools.** Flows, specialists, pages and links never become model tools of their own.
   Three general ones are enough: find in the catalogue, prepare a start or an action from it, consult. A Flow's form
   is fetched when it is chosen.
2. **Profiles before new tools.** A new system that answers a known profile adds no tool.
3. **What is open is at hand.** Beside an entrance its views and actions are active from the start; beside a work
   item its source. The entrance is also the helper's toolbox for the page.
4. **A short core and an index.** Clew's own reads and tools are always active. The rest stand as one line each in
   the prompt, without a schema; the model asks for them, and the ones found are added to the next step's active
   tools. A general read tool that the server validates against the schema is the fallback.
5. **Delegation.** A specialist of Eneo's carries its own tools. To Clew it is one call, however many it has.

Discovery follows scope: a connection closed to the person or to the assistant cannot be found. The search begins
lexical; embeddings are a later, optional step and need an open model that can be self-hosted. The description of a
read becomes the search surface. Measure first: tools and schema size per turn, a fixture of forty systems and three
hundred reads, and a set of questions in Swedish with the read each should reach.

## 8. What the product owner chose

| Question | Answer |
| --- | --- |
| Who a person talks to | One helper that hires others; the panel of D128 stays for talking to a named assistant |
| Files | A base function without Eneo: Clew's own instance of the tool runtime behind a connector. D175 item 1 is revised |
| MCP Apps | Clew draws results itself first; framed views are a later decision, the door kept open |
| Acting alone | Its own data, and actions an administrator has switched on per connection; a sensitive action is always a person's |
| Work in the background | At the person's presence first, the door open to reading while they are away; a signal may come from a connection outside the session |
| The place | "Min AI" in place of "Samtal", as the prototype's own window, with Samtal, Uppdrag, Aktivitet and Minne |
| Tool definitions | Kept small by the layers of section 7 |
| Documentation | Part of the delivery: direction before code, status only in the change that builds |

## 9. The steps

Each step is shown running before the next begins.

0. **Gather.** One umbrella decision with dated notes in the records it changes, the vocabulary, a new architecture
   page, the vision and the project instructions. No new code.
1. **The catalogue the helper can read**, and the tool budget of section 7, measured first.
2. **A prepared tool start**: the form filled in beside the conversation, never stored, started by the person.
3. **Consulting a specialist** as the turn's closing step, with a time limit of its own.
4. **The workbench and the working set**: the connector, one change upstream in the tool runtime so it takes files
   from more than one origin, the dropped file, tables kept from large reads, and a switch per connection for whether
   its answers may be handed to analysis.
5. **The helper's own tools and its rules**: a reminder, a note, a cancellation; an action done alone only where the
   connector declares it undoable and an administrator has switched it on, approved by the server under that rule.
   `execute` never becomes a model tool.
6. **Standing tasks, activity and memory** in Min AI.

Not built: an MCP client or framed views in Clew, a document store in Clew, a model's access to `execute` or to a tool
run, long-lived credentials or reading while the person is away (that needs a successor to
[D103](../decisions/D103-the-session-that-asked-stands-behind-delegated-work.md)), embeddings before the lexical
search has shown itself insufficient, and a tool editor in Clew.

## 10. Open

- Whether the composer gets switches for model tools, as the prototype has, and what they would be called.
- Whether an empty conversation offers suggestions, against the rule of D112 item 7.
- Whether a known question on Start is answered under the field without a model, or always opens Min AI.
- Whether a conversation asked in the pane beside a page is listed in Min AI before it is opened there.
- Whether an entrance's guidance text may be handed to the assistant.
- The helper's name, if it gets one beside "Fråga AI" and "Min AI".
