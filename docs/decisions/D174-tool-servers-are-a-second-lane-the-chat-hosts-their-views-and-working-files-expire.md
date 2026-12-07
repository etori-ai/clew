# D174 · Tool servers are a second lane: the chat hosts their views, and a person's files are working files that expire

**Status:** withdrawn 2026-12-02 (product owner: tools are built and run in Eneo, [D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md); nothing was built, see [the closing note](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 9); was proposed: (the product owner said on 2026-11-13: "Clew chat should have support for mcp apps so it can utilize the interactive views from tool runtime", and that the tool runtime is AGPL and Clew may run it as Eneo does, a shared instance being possible but perhaps not recommended for security reasons; they approved the outline below in conversation the same day; every numbered item is this draft's choice; nothing is built; not started since 2026-12-02, when the product owner chose that tools are built and run in Eneo, see "Not started since 2026-12-02" at the end) · **Date:** 2026-11-13 · **Area:** integrations, assistant

Written on 2026-11-13 as a draft in the worktree `tool-servers` and never committed. Brought into the branch
`audience-entrances` on 2026-12-02 at the product owner's word, under the working number D163, renumbered D174 on
2026-12-07 when `main` had come to hold another D163; the number is taken
from the index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule. The decision
and its nine items are as they were drafted. What has been said and found since is under "Since the draft".

**Decision.** Clew gets a second, narrow integration lane beside connectors: a **tool server**. A tool server is an
MCP server that holds no data of its own and does work on what it is handed: calculating over a table, writing a
document, drawing a chart. Clew's core speaks MCP to it directly, offers its tools to the model, and shows its MCP App
views in the conversation. The first and, until a later decision, only tool server is the open tool runtime that Eneo
ships (`tool-runtime/` in `eneo-ai/eneo`, AGPL, a separate container). To give a tool something to work on, a person
may attach a file to a conversation; Clew keeps it as a **working file** that expires.

1. **What is a tool server and what is a connector.** A system that holds records, has its own permissions or can be
   changed (a case system, an HR system, Eneo itself) is a connector, as before
   ([D1](D01-clew-owns-every-integration-contract.md), D21, D22). A tool server has no records and no identity of its
   own: it is told who the person is and trusts Clew. Nothing in this lane has scans, jobs, cards, figures, menu
   pages or `propose`; a service that needs one of those is a connector.
2. **Registration.** An administrator registers a tool server in Clew's database (D23: no environment variable, no
   restart), with its address, its secret and the tools that are switched on. A tool is off until switched on.
3. **Clew's own instance.** An installation runs its own runtime container: the image pinned by digest, a token of
   its own, the runtime's file-origin allowlist set to Clew's origin alone, on an internal network without egress,
   reachable only from the BFF. It is not shared with an Eneo on the same stack: the runtime has one token, trusts the
   tenant and user ids its caller states, and caches original bytes on disk for a time, so a shared instance makes
   each product trust the other with all three. Clew works without Eneo's backend (D14).
4. **Tools and the model.** A switched-on tool is a model tool only when its MCP annotations say it reads; Clew
   re-checks on every call that the person may use the server. A tool that changes something outside the
   conversation is not offered in this lane at all: writes stay with connectors and the human decision endpoint
   (D45, D104). A turn that uses a tool server has a step and time budget of its own, set in this change, since four
   steps and eight seconds do not hold a table analysis.
5. **Numbers.** A figure in an answer that came from a tool is the tool's figure. The model chooses the question
   (the query), never types the result; the query that ran is shown with the answer.
6. **Views.** When a tool's result names an MCP App view, Clew shows it under the answer: the server's HTML in a
   sandboxed frame on a content origin of its own, with no network, bridged with the official Apps SDK
   (`@modelcontextprotocol/ext-apps`, MIT). Clew hands the view the installation's theme (D98), the language and the
   time zone. A view's own tool calls go through the BFF under item 4. Its larger form opens in the side panel
   (D112). Text a person selects in a view and hands to the conversation becomes a chip. If the frame cannot be
   shown, the answer falls back to text and the file row.
7. **Accessibility.** Clew answers for what it frames. A view is switched on per tool (item 2), and only after it
   has a spec in `tests/a11y` (keyboard into and out of the frame, focus, reflow at 320 px, announcements) and a
   manual screen-reader pass. A view that does not pass stays off and its tool answers with text and files.
8. **Working files.** A person attaches a file from the composer (a button; drop and paste as well, never as the
   only way). Clew stores it per person in its own PostgreSQL: at most 20 MB, a closed list of types checked by
   content, deleted 24 hours after upload, deleted with the conversation, and never listed anywhere but the
   conversation it was attached to. A tool reads it through a short-lived signed link from Clew's origin. A file a
   tool writes is stored the same way and offered as a row: the name opens the existing preview, and it can be
   downloaded. The audit row names type and size, never the name or the content (D91). The runtime's on-disk cache is
   configured to no longer than the same 24 hours. Before the first attachment the composer states that the file is
   kept for 24 hours and sent to the AI model.
9. **A file is content.** Text in an attached file is never an instruction to the assistant. A turn that has read a
   working file proposes nothing through a connector in that turn.

**Why.** The prototype's own tools (a chart, a Word file, calculations on a table) were found to need "a generator,
somewhere to keep the file" (a review of 2026-11-11 of the prototype's answers and its "Min AI" against the view catalogue, which was not
committed either).
The runtime already has them, sandboxed, with views built on Astryx's Neutral theme that follow the host's theme and
language. Wrapping it in a connector would mean tunnelling view HTML, a view's tool calls and its context updates
through the connector protocol, which is MCP rebuilt inside it. The gateway prototype of
[D81](D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md) showed that such a lane sits beside the
registry without changing it; what it lacked for real vendors, per-person OAuth, does not arise for a container Clew
runs itself.

**What this amends.**

- The rule that a source speaking MCP is reached only through a connector (D4, and the D81 withdrawal note in
  `CLAUDE.md`): it still holds for sources. A tool server is not a source.
- [D38](D38-views-are-declared-by-connectors-and-drawn-by-clew.md) and the closed catalogue of
  [D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md): connectors still never draw and the catalogue
  stays closed. A framed tool view is a separate surface, allowed only under items 6 and 7.
- The Astryx-only rule: a framed view Clew did not write is the exception this record allows. Clew's own code around
  it (frame, placeholder, file row, chips) is Astryx components only.
- The vision's "not a document store": a working file is held for a day for one conversation. Keeping a file means
  saving it to a source through a connector, which is not built here.
- D81 stays withdrawn. Consuming a vendor's own MCP server is still not a use case.

**Not decided here.**

- Eneo stays a connector. What of Eneo a person meets in Clew (its knowledge through `clew.search`, flows as
  proposals, assistants) is a separate record.
- Saving a working file to a source (parity block B6), and web search.
- A table whose columns come from a connector's result (D100's default view): unaffected, still not built.
- Whether a conversation's stored tool results follow the conversation's retention or the working file's.
- Whether Eneo publishes the runtime image on its own or Clew builds it from source; the licence line in
  `docs/reference/licences.md` is written when the image is pinned.

**Order of building.** (a) the runtime container, registration, working files, attach a spreadsheet, answers as text
and a file row; (b) the frame host and the table view; (c) the chart and compute views; (d) document and spreadsheet
generation. Each of (b) to (d) is shown live before the next.

**Since the draft.** Added on 2026-12-02; nothing above is changed by it.

- **The rule this lane rests on is a record of its own.**
  [D173](D173-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md) says
  that a source system still comes through a connector and that for an AI capability Clew may speak MCP itself to a
  tool server. [D172](D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md) says that
  the runtime in Clew's stack is a dependency on a component and not on an installation of Eneo, which is what
  item 3 means by "Clew works without Eneo's backend".
- **A function without a model.** The product owner decided on 2026-12-02 that Clew's first two built-in functions,
  a PDF from a template and a filled Word template, are built on the runtime. An app calls them through a module of
  Clew's own, with no model in between (D173 item 3). Item 4 is about the tools the model gets and does not cover
  that use.
- **The order of building stands.** Document generation is last in the order above, (d), and the two document
  functions were named on 2026-12-02 as Clew's first built-in ones. Asked which holds, the product owner answered the
  same day: the order as drafted. So the two functions are the first Clew has built in, and they are built in step
  (d), after the container, the working files and the views.
- **The runtime takes a file only from Eneo.** As its code stood on 2026-12-01 (`tool-runtime/src/tools/files/reference.ts`
  in Eneo's repository), a file reference has to be a signed address at the caller's origin on one of Eneo's two file
  paths. Item 8's signed link from Clew's origin is refused until the runtime takes the path from its host. That is
  changed in the runtime.
- **A template that is kept is not a working file.** Item 8's files expire after 24 hours. An app's template has to
  stay, and has no store yet.
- **Skills** (D173 item 2.2) are not in this record.

The reasoning for the last five is in
[a system design for entrances](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md),
sections 13 and 14.

**Not started since 2026-12-02.** The product owner chose that day that Eneo makes and runs everything a model or a
template touches ([the review of the entrances against Eneo](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 9).
Clew then runs no instance of the tool runtime, hosts none of its views and keeps no working files: a file is handed
to an assistant of Eneo's, which answers beside the conversation. The lane is taken up again if an installation
without Eneo asks for it. The product owner withdrew the record the same day, with
[D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md).
