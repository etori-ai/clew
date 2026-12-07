# D173 · For AI capabilities Clew is an MCP host; a source system still comes through a connector

**Status:** withdrawn 2026-12-02 (product owner: tools are built and run in Eneo, [D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md); nothing was built, see [the closing note](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 9); was provisional the same day · **Date:** 2026-12-02 · **Area:** integrations, platform

Written on 2026-12-02 under the working number D162. Renumbered D173 on 2026-12-07, when `main` had come to hold
another D162; the number is taken from the index on the day the record lands on `main`, by [D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Decision.** [D4](D04-foreign-mcp-servers-are-wrapped.md)'s rule is split by what is on the other side.

1. **A source system: unchanged.** Records, work and decisions come through the connector protocol
   ([D21](D21-integrations-are-module-services.md)), which carries what MCP's tools do not: the person a call is made
   as, a scope, a declared view, a draft a person decides and an execute that runs only after. A vendor's MCP tools
   are wrapped by a connector, as D4 says, and a connector may speak MCP to its own source.
2. **An AI capability: Clew may speak MCP itself, as a host, to a tool server.** A tool server holds no records and
   has no permissions of its own; it does work on what it is handed. In this order:
   1. The tool runtime, for the functions of an app and of the assistant.
   2. Skills, served as resources in the way MCP's Skills extension defines.
   3. The runtime's interactive views in a conversation.
   4. An organisation's own MCP servers, as tools for the assistant. Not started before it is asked for.
3. **A function Clew has built in stays a capability.** Where a module of Clew's own offers a function and the
   runtime answers it, the module owns the capability and the runtime is its adapter, so an app calls it with no
   model in between. An MCP tool does not by itself become a capability, a view in the menu, a scan or a step of a
   job.
4. **What holds for every server under item 2.**
   - An administrator registers it, with an audience. Discovering a tool does not allow calling it.
   - Identity and scope are checked on Clew's server on every call. No credential and no trusted identity is in the
     browser.
   - A tool that reads may be given to the model. A tool that changes something outside the conversation is not
     offered in this lane: writes stay with connectors and the human decision
     ([D45](D45-approved-intent-precedes-source-dispatch.md)).
   - What a server sends, its descriptions, resources and interfaces, is untrusted. An interface runs in a sandbox,
     and the content security policy is widened for it by a decision of its own
     ([D145](D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md)).
   - Every call writes its audit row, without the call's content.
5. **Another party's server begins with sign-in per person.** The tool runtime is a container of Clew's own stack,
   reached with one secret, and acts only on what Clew hands it, so it needs none. A server that holds a person's
   data does, and item 2.4 is not started before that is designed; whether such a server's changing tool may become
   a proposal is decided then.

**An earlier draft of this lane.** It was worked out on 2026-11-13 in a record that was never committed, a file
left in the worktree `tool-servers`, and was brought in on 2026-12-02 as
[D174](D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md). Its status line says the product owner approved its outline that day. It has
what this record leaves out: how a tool server is registered, that Clew runs an instance of the runtime of its own
and does not share Eneo's, which tools the model gets, how a view is framed and made to hold the accessibility
requirement, and working files that a person attaches and that expire after 24 hours. This record states the rule
that draft rests on, as the product owner put it on 2026-12-02, and adds two things the draft does not have: an app
that calls a function without a model (item 3) and Skills (item 2.2). Where the two differ, D174's items
are the detail and this record is the rule.

**Why.** The product owner, 2026-12-02: "Tanken var att en connector inte skulle använda MCP då det inte passade
särskilt bra med modellen. Men i AI usecasen tycker jag det är värt att revidera." The connector protocol exists
because a source of records needs more than a tool call; that reason does not reach a function that turns a template
into a document, or instructions for a model, for which MCP is the open standard and the repository's rule is to
prefer standards over an interface of its own. The prototype of
[D81](D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md), built and removed in November, showed that
Clew's rules can be kept around a tool that is not Clew's, and what was missing
([its closing note](../reviews/2026-11-11-external-mcp-chat-services-exploration.md)): sign-in per person, a
production host for interfaces, and writes through the execution ledger. The first does not arise for a container
Clew runs itself.

**Not established.** The module that offers the built-in functions and its port. The page where an administrator
registers a server. The sandbox for an interface. Whether item 2.4 is wanted at all.

**Replaces.** Refines D4: its default for a vendor's tools stands, and its allowlist for passing a tool to the model
is narrowed by item 4 to a tool that reads. D81 stays withdrawn: it was withdrawn because "consuming a vendor's own MCP server is not
a use case now", and items 2.1 to 2.3 are about a component of Clew's own stack. `CLAUDE.md` says that external MCP
servers are not consumed directly; that line stands for a source system and is reworded when this record is accepted.
The reasoning is in
[a system design for entrances](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md),
section 14.

**Since.** On 2026-12-02 the product owner chose that Eneo makes and runs everything a model or a template touches
([the review of the entrances against Eneo](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 9).
Item 1 holds. Items 2 to 5 are not started: Clew runs no tool runtime of its own, a tool reaches Clew as something
Eneo's connector declares, and a question about a file is handed to an assistant of Eneo's. They are taken up again
if an installation without Eneo asks for tools. The product owner withdrew the record the same day, with
[D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md); item 1 is [D4](D04-foreign-mcp-servers-are-wrapped.md)'s rule and stands there.
