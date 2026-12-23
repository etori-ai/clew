# D176 · One assistant over one catalogue: an entrance sets out what the assistant also reaches, and Min AI is its window

**Status:** provisional (product owner, 2026-12-11: the concept and its plan were approved, the boards answered with "Ja, skriv besluten"; steps 1 to 3 of the order built 2026-12-11 and steps 4 to 6 on 2026-12-12, the sixth without Min AI's own window; accepted when a person in an installation has handed the assistant a file and had an answer that read at least two connected systems, and has had one tool's start prepared for them from a conversation), item 8 amended by [D180](D180-personal-mandates-for-assistant-actions.md) · **Date:** 2026-12-11 · **Area:** product, integrations, ui

**Amended 2026-12-14 by [D180](D180-personal-mandates-for-assistant-actions.md).** Automatic action in a connected
system also requires the person's mandate, checked at decision and at dispatch. The step 5 account below
describes the original implementation.

Written under the working number D176 on the branch `entrances-step-3`; the number is taken from the index on the day
the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Context.** The assistant, the entrances, Eneo and MCP had each been decided in records of their own, and they pulled
apart: the assistant only read, an entrance's tools never reached a conversation, a file could be given to nothing in
Clew, and a server that speaks MCP had been taken in and withdrawn three times
([D81](D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md),
[D173](D173-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md),
[D174](D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md)). The product
owner asked for one concept that covers an economist who hands over a file and asks across three connected systems
and Clew's own data, and that can be said in a minute. What the code does today, where the records disagree and what
was weighed is
[the review](../reviews/2026-12-11-one-assistant-one-catalogue-and-a-plan-to-build-it.md); how the parts hang
together is [the assistant and the catalogue](../architecture/assistant-and-catalogue.md).

**Decision.** Clew is the place. The assistant is the person's helper there. Everything a person may open or start
is one catalogue. An entrance sets out a selection of it for a profession; the assistant reaches the same when the
person asks. Systems are connected, a workbench computes, and Eneo is the workshop where tools and specialists are
made.

1. **One assistant, and it is Clew's.** A person talks to one assistant. It reads as the person, prepares for the
   person, and carries out alone only what item 8 allows. The button is "Fråga AI" and the place is "Min AI"
   (item 10). It has no name of its own.
2. **The catalogue is the entrance's kinds of item.** What a person may use is of the seven kinds an entrance places
   ([D178](D178-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md),
   `ENTRANCE_ITEM_KINDS` in `packages/contracts/src/entrances.ts`): `view`, `figure`, `action`, `tool`, `assistant`,
   `link` and `page`. The rule that ties the two ways in together: **what an entrance can set out is what the
   assistant can reach**, resolved for the same person by the same rule, so the assistant never reaches what the
   person could not open, and nothing can be placed that the assistant has no way to. A new kind is still D178's
   numbered decision.
3. **What the assistant does with each kind.**

   | Kind | The assistant | Who carries it out |
   |---|---|---|
   | `view`, `figure` | Reads it, as the person | The assistant; a read is no decision |
   | `action` | Fills it in as a draft ([D137](D137-an-action-says-which-record-it-is-about-and-the-assistant-fills-in-the-actions-of-what-stands-open.md)) | The person, in the action dialog; the assistant alone only under item 8 |
   | `tool` | Prepares its start: the tool opens beside the conversation with its form filled in | The person presses Starta. The assistant never runs a tool |
   | `assistant` | Consults it: says which specialist can answer and, on the person's yes, sends the question; the answer lands in the same conversation, marked as that assistant's own | The other system answers. Nothing but the question follows it until the `forward` mark of [D125](D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md) item 10 is built, and the person is asked first, as its item 11 has it |
   | `link`, `page` | Names it and gives the way there | The person opens it |

   What the assistant filled into a tool's form is kept nowhere
   ([D179](D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)
   item 9). The panel beside a conversation, where a person talks to a named assistant themselves
   ([D128](D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md)),
   stays, and a consulted answer leads to it ("Fortsätt med …").
4. **The catalogue is data to the model, not a tool per thing.** However many tools, assistants, pages and reads an
   installation has, the model is handed a short list:
   - Three model tools reach the catalogue: `clew.find` (search it), `clew.prepare` (prepare a start or an action
     from it) and `clew.consult`. A tool's form is fetched when the tool is chosen.
   - A system that answers a profile Clew already joins (`clew.search`, `clew.errands`, `clew.requests`,
     `clew.news`) adds no model tool.
   - What stands open is active: beside an entrance its views and actions, beside a thing its source.
   - A short core is always active (Clew's own reads, the assistant's own tools of item 9, the workbench when the
     conversation has working material). Every other read is one line of an index in the prompt, and the ones
     `clew.find` returns are activated for the following step.
   - A specialist in Eneo carries its own tools. To Clew it is one call.

   Finding follows reach: `clew.find` answers only what the registry gives this person and has not closed to the
   assistant, so a closed connection cannot be found. The search is lexical first. Nothing here may depend on one
   model vendor's own tool search: it works with an open-weight model over the OpenAI-compatible protocol. The size
   is measured before it is changed (model tools and schema characters per turn, in `MessageMeta.modelCall`); the
   budget to try is at most 25 definitions in a step.
5. **A file handed to the assistant is a base function, without Eneo.** A connector, `workbench`, runs Clew's own
   instance of the tool runtime and holds short-lived files and tables. A person hands a file in the composer; it
   goes to the workbench, never into Clew's database and never whole into a model's context. The conversation gets
   **working material** ("arbetsmaterial"): the file, and every read whose answer is too long to hand a model, kept
   as a table. The assistant asks questions of the tables and is handed small results. Working material expires by
   itself and the person can remove it at once. An administrator decides per connection whether its answers may be
   computed on ("Svar får räknas på"). The audit row of a handed file carries its size and checksum, never its name
   or content.
6. **Clew speaks MCP to nothing, and draws results itself.** An MCP server that gives an assistant capabilities is
   registered in Eneo and reaches Clew inside a specialist or a tool. A source system that speaks MCP is reached
   through a connector ([D4](D04-foreign-mcp-servers-are-wrapped.md), as written). An answer is drawn with Clew's
   closed views (`table`, `series`, `document` and the rest,
   [D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md)). A framed view that another server draws,
   as MCP Apps have them, is not taken and not ruled out: it is a decision of its own, against the content security
   policy ([D145](D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md)),
   the document reader ([D79](D79-semantic-views-and-versioned-document-review.md)) and WCAG.
7. **Without Eneo** everything but tools, specialists and Eneo's knowledge works, the file included
   ([D172](D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md)). Where one of those
   would stand, the page says that it is not available.
8. **Three levels, and what the assistant may carry out alone.** This fills in the governance
   [D104](D104-the-model-does-the-work-a-floor-holds-without-it-and-the-assistant-may-act-alone-within-limits.md)
   left open. The assistant may read; prepare, which is the default; or carry out alone. Alone, only:
   - in its own data in Clew, which is the person's (item 9); and
   - an action of a connected system that the connector has declared can be undone **and** that an administrator
     has switched on, per action, on Administration › Anslutna system, with an audit row. An action that is not
     declared undoable cannot be switched on, so a sensitive action is always a person's.

   Such an act runs as the person through the execution ledger
   ([D45](D45-approved-intent-precedes-source-dispatch.md)): the server approves the assistant's proposal under the
   administrator's rule, with the person's authorization checked at that moment. `execute` is still never a model
   tool and the decision endpoint is still not one. The audit row names the assistant as the one that acted, the
   rule that let it, and the model turn
   ([D91](D91-one-logger-opentelemetry-export-and-the-model-turn-in-the-audit-trail.md)). The person gets a receipt
   with Ångra in the conversation and a row under Aktivitet.
9. **The assistant's own tools: reminders, standing tasks and notes.** The assistant may set a reminder and a
   standing task ("uppdrag") for the person, without a card and recurring, on the timers Clew already has
   (`timer_intent`, the durable workflows of
   [D85](D85-dbos-transact-replaces-temporal-as-the-durable-engine.md)). A standing task is set off by a time or by
   a signal from a connection. What it reads as the person is read when the person is next present
   ([D103](D103-the-session-that-asked-stands-behind-delegated-work.md) item 4, unchanged), and the task says so.
   Its result arrives as a work item in Att göra. Memory is notes the person can read and remove, with a switch
   that stops new ones; nothing is remembered that the person cannot see.
10. **Min AI is the assistant's place, a window of its own.** The place "Samtal" is named "Min AI". It follows the
    reference prototype: no ordinary navigation, a band with the way back to Start, and four pages: Samtal, Uppdrag,
    Aktivitet and Minne. Earlier conversations stand in a column beside the conversation, grouped by when, which the
    person can fold in and which is the shell's drawer on a phone. Three ways lead to the assistant:

    | Way in | What happens |
    |---|---|
    | The line to ask on Start | A new conversation opens in Min AI. Under the line stand the latest conversations |
    | "Fråga AI" on a page | The pane beside the page, which knows what is open ([D141](D141-the-assistant-is-asked-beside-every-page-through-one-button-and-one-pane-of-the-page-frame.md)); "Öppna i Min AI" moves the conversation there |
    | Min AI | A new conversation, the earlier ones, and the assistant's tasks, activity and notes |

    A conversation asked beside a page is listed in the column with the page's name. One conversation is still a
    "samtal", and the address stays `/conversations`
    ([D43](D43-addresses-are-english.md)). The window is built from Astryx's `AppShell`, `TopNav`
    and `SideNav` and the `ai-chat-landing` and `ai-chat` templates; nothing in it is positioned by hand.
11. **Documentation is part of each step.** The direction is written before code, in the change that carries this
    record. `docs/reference/status/` changes only in a change that builds something.

**Order.** Six steps, each shown before the next: the catalogue as the assistant reads it, with the measurement and
the budget of item 4; a prepared tool start; consulting a specialist; the workbench and working material; the
assistant's own tools and the rule of item 8; standing tasks, activity and memory, with Min AI's pages. Min AI's
window and name are built with the first step that needs them. Each step's files and tests are in the review,
section 9.

**Step 1 built, 2026-12-11.** The measurement and the budget of item 4 (`TOOL_BUDGET`, 25 definitions in a step;
the rest of a person's reads as an index in the prompt, found with `clew.find`), the tools a person may run told to
the assistant as data, and an entrance's tools and assistants told beside it. Nothing of steps 2 to 6, Min AI's
window included, and no change to the interface. What it does and how it is tested is in the
[implementation status](../reference/status/assistant.md#the-catalogue-as-the-assistant-reads-it); it has not met a
running model.

**Step 2 built, 2026-12-11.** A prepared tool start (item 3, the `tool` row): `clew.prepare` reads one tool's form
for the model and checks the values the model fills in, the turn's answer hands them to the browser and to nothing
else, and the tool's own page opens with its form filled in and a notice that asks the person to check it before
they press Kör. Kept with the answer and in the turn's audit row: which tool, and in the row how many fields, never a
value. Three things differ from the item as written. The tool opens on its own page with the conversation as its way
back, not beside the conversation: the product owner said the same day that the design will change and that the
platform's foundation comes first. The model names a tool by an id (`<connector>:<ref>`) it is told with the tool
and told never to write. And an action is not prepared through `clew.prepare` yet; the assistant drafts an action of
what stands open, as before. What it does, how it is tested and the one turn tried by hand against the development
stack's model are in the [implementation status](../reference/status/assistant.md#a-prepared-tool-start).

**Step 3 built, 2026-12-11.** Consulting a specialist (item 3, the `assistant` row): one model tool, `clew.consult`,
in the place of `clew.handOver`. The question this record left open, whether the assistant may consult without
asking the person first, the product owner answered the same day in the session that writes the knowledge-retrieval
decision (working number D177 on the branch `knowledge-retrieval`, item 9; "får inte bli för mycket frågor hela
tiden"), and the step is built to that answer: an administrator's switch per connection with the assistants profile,
off by default and audited. On, the assistant is asked in the middle of the turn with the person's message as
written and nothing else, its answer is kept and drawn as its own, Clew's model gets it as material and adds only
what its own reads add, and each consult has an audit row in the turn's transaction. Off, the person is asked first,
as [D125](D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md) item
11 has it. A question D125 item 13 holds is neither sent nor offered. That record is not on this branch: the bullet
on consulting under "Not established" below and its row among the open questions stand until the change that
carries it removes them. Two things differ from the plan. The plan gave the consult to a closing step of the turn
with the answer in the place of Clew's own; as built the turn goes on after it, since the owner's answer has Clew
add what its own reads add. And the plan said the switch needs a column: it is kept in the connector row's
governance on the profile's listing read, beside the switch that closes that read to the assistant, with no
migration. What it does, its limits and the two turns tried by hand against a local Eneo are in the
[implementation status](../reference/status/assistant.md#an-assistant-consulted-in-a-turn).

**Step 2 changed, 2026-12-11.** The product owner tried the prepared start and asked for three things: more in the
card than the tool's name, a card that survives a reload, and the values kept ("Låt värdena ligga kvar och
granskningsraden vara oförändrad"), since a person who returns to a conversation wants to see what was filled in.
Item 3's "What the assistant filled into a tool's form is kept nowhere" therefore gives way: the values are kept
with the answer that prepared them, in the conversation's stored turn and nowhere else, and are erased with the
conversation. The turn's audit row is as it was, the tool and how many fields. The card under the answer lists each
filled-in field with its value, says which required fields are left and which files the person adds, and opens the
form filled in whenever it is pressed.
[D179](D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)
has the same note. What is kept is what the assistant filled in, not what the person then sent.

**Step 4 built, 2026-12-12.** The workbench and working material (item 5). The connector protocol gets a new
profile, `workbench`: five reads (`material`, `inspect`, `query`, `bars`, `lines`) and two routes of its own, a put
whose body is the bytes and whose assertion names the item, and a release. `connectors/workbench` serves it with its
own instance of the tool runtime, pinned by digest, as a separate container. A person hands a table file (CSV, TSV,
Excel, at most 20 MiB) where the question is written; Clew's assistant reaches the working material through three
model tools of its own, `clew.inspect`, `clew.query` and `clew.chart`; a read too long for the model is kept as a
table where an administrator has switched on "Svar får räknas på" for the connection; an item expires eight hours
after it was put and is removed at once on the person's press. What it does and what limits it is in the
[implementation status](../reference/status/assistant.md#working-material-and-the-workbench). Builders' choices, none
of them the product owner's yet:

- No change was needed in the tool runtime. The plan expected one, since the runtime takes a file only as a link in
  the form of its own project's attachment links; with an instance of its own, the connector serves its items at
  links of that form and signs them itself.
- The model asks in SQL, one SELECT at a time, in the engine's dialect. That ties the three tools' descriptions to
  the engine behind the profile.
- A chart is the workbench's own read drawn by the existing `series` view; a result table is given in the answer's
  text, because a declared view names its columns and a query's are not known beforehand. No view kind is added
  (D100's closed catalogue stands).
- The runtime's code execution and its document and chart tools are not reached: the profile is tables only.
- With the reference, Clew keeps an item's name and row count on the message that brought it, and a chart's query in
  the answer's stored view. Item 5's "a reference that expires" is therefore not the whole of what Clew keeps; the
  audit rows hold neither.
- The working material is listed in the composer's drawer; the pane beside the transcript that the interface spaces
  decide is left for when the conversation's page is redrawn.
- "Svar får räknas på" is off for every connection until an administrator turns it on, and covers a connection's
  reads together.

**Step 5 built, 2026-12-12.** The assistant's own tools and the rule for acting alone (items 8 and 9, and of item 3
the `action` row). Three model tools, `clew.remind`, `clew.note` and `clew.cancel`, write in the person's own data;
a manifest's `execute` may declare `undo: { capability, minutes }`; an administrator switches "får utföras av
assistenten" per such action on Administration › Anslutna system; and under that rule the server decides the item's
action in the turn, through the person's decision path and the execution ledger, with the assistant as the audit
row's actor and the rule, the conversation and the model named in it. An action that stands by itself is found with
`clew.find` and prepared with `clew.prepare`. An answer lists what was done, each with Ångra. What it does and what
limits it is in the
[implementation status](../reference/status/assistant.md#the-assistants-own-tools-and-what-it-carries-out-alone).
Builders' choices, none of them the product owner's yet:

- A reminder of the assistant's is not a `timer_intent`, which item 9 names: that is a slot on a work item, one of
  each kind per item. It is a row of its own (`assistant_task`) and one scheduled job per time it is due, on the
  same durable engine, fenced by the row.
- A reminder that is due comes as a work item in Att göra, from a core connector of Clew's own (`assistant`, area
  "Påminnelser"), not to the bell as a reminder on a card does. A recurring one has one open item at a time.
- A note is kept only when the person asks to have something remembered, and what the person has kept is told to
  the model on every turn. The switch that stops new notes is left for step 6 with the page that lists them.
- A standing task is not built in this step; item 9's reminders and notes are.
- The two questions marked "before step 5" among the open questions were not answered. The step is built with the
  narrowest reading of each: one switch per action for the installation, off until an administrator turns it on;
  nothing asked of the person beforehand; at most one action carried out in a turn; only an item whose actions are
  one execute and otherwise reads, with every required ask filled in and no review of documents.
- The server acts only on the item the model's own call in that turn answered with (a propose it called, an action
  it prepared), never on another item that waits for the person. A standing action has one item per person, so an
  action prepared earlier and left open is that same item, and it is sent with the values of the turn that acts.
- That a decision was made under the rule is kept on the execution's presentation (`by: 'assistant'`), so the item's
  events say "Clew beslutade" for it; the person's undo is the person's. Undone, the item is
  finished and is not opened again as a draft (product owner, 2026-12-12): it was made by the person's ask and
  never theirs to decide.
- An action that stands by itself reaches the model as data with an id (`action:<capability>`), through the two
  generic tools, as item 4 says of the catalogue. Its values are kept as the answer's draft, as a propose's are.
- The limits (50 reminders, 50 notes, 300 characters, 730 days ahead, ten acts in an answer, four seconds' wait for
  the source) are the builders' numbers.
- "A row under Aktivitet" (item 8) is not built: the audit rows it will read are written.

**Step 6 built, 2026-12-12.** Standing tasks, activity and memory, with Min AI's pages (items 9 and 10, and of item 8
the row under Aktivitet). The assistant sets a standing task with `clew.task`, by a time or by a connected system;
set off, it is carried out as the person only while they are present, in a turn of the assistant's that reads and may
prepare and nothing else, and its answer comes as a work item in Att göra. The person reads their tasks, reminders,
notes and what the assistant did on three pages of Min AI, and switches off new notes there. The place is named
"Min AI". What it does and what limits it is in the
[implementation status](../reference/status/assistant.md#standing-tasks-activity-and-memory-and-min-ais-pages).
Builders' choices, none of them the product owner's yet:

- **Min AI's own window and the column of earlier conversations are not built.** The product owner's steer while the
  steps were built was that the design will change soon and that the platform's foundation is what matters now
  ("det viktiga är att vi har grundplåten"), so the four pages stand in the ordinary page frame, as a row of pages under the place's title. Item 10 stands as decided.
- The addresses are `/conversations/tasks`, `/conversations/activity` and `/conversations/memory`, as the boards
  write them.
- Present is the person's most recently active signed-in session, active within D103's fifteen minutes, read when
  the task is to run. Nothing of a session is kept with a task. Absent, nothing is called and the task waits; it
  is brought forward when the person next asks for their work items.
- A signal from a connection is an open work item of that connection for the person that the source made, or
  changed so that it came back to them, since the task last looked. It is looked for when the person is next here,
  and it sets a task off at most once an hour. The scan, push or watch that wrote the item ran with no
  session, as item 9 says; the task itself never reads while the person is away.
- A standing task's turn has none of the assistant's writing tools, is not handed to another system's assistant,
  and never acts under the rule of item 8: nobody is watching it. A propose or a prepared action it makes waits for
  the person.
- The result is the answer as the item's summary and message, with the answer's record of whom it is about
  (D150), and one open item a task. The answer in full, with what it drew, stands in a conversation of the person's,
  one per run.
- Memory's switch stops new notes only: the notes kept stay and are still told to the model.
- Aktivitet lists the audit rows whose actor is the assistant and whose owner is the person, and nothing the
  person did themselves. A row's text is joined from what it is about while that exists.
- The limits (ten standing tasks, 300 characters, one run each time it is set off, three minutes for the answer,
  an hour between runs a system sets off, five minutes between attempts to run a waiting task) are the builders'
  numbers.

**Why.** The product owner, 2026-12-11, asking for the concept: "jag är rädd att det spretar". Shown the choices,
they answered:

- on who a person talks to: "En hjälpreda som anlitar andra";
- on a file: "Jag får för mig att det ändå är en så pass core funktion så man vill kunna göra det i clew utan eneo",
  and as "Egen instans bakom en anslutning";
- on views another server draws: "bäst att köra på A men hålla dörren öppen för B", where A is Clew's own views;
- on acting alone: "Även ofarliga åtgärder i system";
- on work in the background: "Vi borde kunna komma ganska långt på A tänker jag, men hålla dörren öppen för B", A
  being work while the person is present, adding that information may come from connections outside the session;
- on the place: "Samtal ska nog heta 'Min AI' istället. Och vi behöver ett sätt att navigera mellan gamla sessioner
  där också. En fråga från AI inputen på startsidan startar en konversation på Min AI sidan", with the assistant in
  context staying in the pane beside a page; then "Kolumn bredvid samtalet" and "Flikar i Min AI";
- on the model's tool list: "Hur löser vi så clews assistent inte blir överbelamrad med tool definitioner?";
- on the documentation: "En del av planen är också att uppdatera docs så den reflekterar detta".

The rule of item 2 is what keeps the parts from growing apart again: a kind of thing that only an entrance could
show, or only the assistant could reach, would be the same split under a new name. A tool per catalogue entry was
weighed for item 4 and left, since the list would grow with every Flow an installation publishes; a vendor's own
tool search was left because an open-weight model must be enough. For item 5, sending the file to an assistant of
Eneo's ([D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md) item 7) was
what stood; it leaves an installation without Eneo with nothing to hand a file to, and the answer in a panel beside
the conversation, where it cannot be joined with what Clew read. For item 8, a level per person and limits by count
or amount were not asked for and are left open. For item 10, the name was changed because "samtal" already means
other things in a municipality (a development talk, a follow-up talk) and because the place now holds more than
conversations.

The screens are drawn from the application's own components on the canvas "Clew · en hjälpreda, en katalog, två
vägar in" ([design canvases](../reference/design-canvases.md)), boards 6 to 18.

**Not established.**

- The six steps are built as the notes under "Order" say, the sixth without Min AI's own window and its column
  of earlier conversations, and nothing outside the repository has met any of it.
- How many model tools a person is handed today is counted in the connectors' declarations (about fifty in the
  development stack), not measured per person; step 1 records it per turn and nobody has read it yet. That the
  active tools can grow between the steps of one turn is built in step 1 and held in one turn tried by hand against the development stack's model (the status page
  says which), not with an open-weight one; if
  they cannot, one generic read that the server validates against the chosen read's schema takes its
  place.
- The workbench, after step 4: how long working material should live (eight hours as built, the boards say a
  day), whether a file's name and a chart's query may be kept with the conversation, whether files that are not
  tables are taken, and how a column of long numbers written as text keeps its digits (the engine types a column
  from text; declared column types are a change in the runtime).
- Whether a connector must prove the undo it declares. Step 5 added the manifest field (`undo` on an execute) and
  Clew trusts it; nothing checks that every result names the undo with the declared minutes.
- Whether there should also be unit rules and limits by count, rate or amount. D180 settled the need for
  personal delegation on 2026-12-14.
- The line between what a person asked and what a document, a card or a source row says. Text found in what the
  assistant reads is content and never an instruction; how that is held when it may act alone is not designed,
  and step 5 is built with the prompt's rule, the undo window and the receipt only.
- Reading as the person while they are away needs a successor to D103. It is not decided, and step 6 is built
  without it: a task set off while the person is away waits.
- Whether a standing task's turn may ever act under the rule of item 8, and what a signal from a connection is
  beyond "a work item it raised". Step 6 is built with the narrowest reading of each.
- Whether a framed view of another server is ever taken (item 6).
- How a conversation asked beside a page is marked in the column (the
  boards write the page's name at the row's end), and whether the composer gets the prototype's switches for kinds
  of tool and its suggestions (the boards draw neither).
- Whether a question on Start that matches a catalogue name is answered without a model.
- Whether the assistant may consult a specialist without asking the person first. D125 item 11 holds: the product
  owner saw a question handed over by itself on 2026-11-14 and asked that the person be asked first. Board 11 draws
  the consulted answer with no question before it, and is not a decision to change that.
- Whether an editor's guidance text may be given to the assistant
  ([open questions](../maintainers/open-questions.md)).
- No board was read with a screen reader.

**Replaces.** No record is superseded. These are amended, each with a dated note in its own file:

- [D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md): item 1 ("Clew's
  own assistant is given no file", "no tool runtime in its stack") and item 7 (a file in a conversation goes to an
  assistant of Eneo's; the assistant only says which tool fits) give way to items 5 and 3 here. Eneo still makes and
  runs every tool.
- [D172](D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md): its item 5, a component
  of Eneo's project in Clew's own stack, is taken up again for the tool runtime, behind a connector.
- [D128](D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md):
  unchanged. Its item 4, Clew suggests and the person says yes and the answer stands in the transcript, is what
  item 3 here names consulting, and its panel is where a person goes on with that assistant.
- [D104](D104-the-model-does-the-work-a-floor-holds-without-it-and-the-assistant-may-act-alone-within-limits.md):
  item 8 answers who decides that an action is sensitive, how the level is set and how it shows.
  [D8](D08-every-action-works-without-the-model.md) and [D4](D04-foreign-mcp-servers-are-wrapped.md) get a line in
  their status.
- [D179](D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md):
  a tool's listing and declaration may be read for the model; a run, its status, its result and its files stay
  refused to it.
- [D122](D122-the-assistant-may-read-and-propose-whatever-the-person-who-asks-may-and-adding-a-model-is-answering-for-it.md)
  item 4: the administrator's switch gets two neighbours, whether a connection's answers may be computed on and
  whether an undoable action may be carried out by the assistant.
- [D103](D103-the-session-that-asked-stands-behind-delegated-work.md): unchanged, with a note that reading in
  absence is an open door and not a rule.
- [D130](D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md) item 20,
  [D112](D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) (the first
  amendment's item 7) and [D116](D116-start-and-the-row-under-it-are-clews.md): the prototype's Min AI, a window of
  its own with the conversations in a column, is taken, and the place takes its name.

`docs/vision.md` is amended in the same change. The working rule in `CLAUDE.md` that an assistant's proposal is
carried out only through the human decision endpoint stands until item 8 is built, and says so.
