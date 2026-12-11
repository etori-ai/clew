# D4 · Foreign MCP servers are wrapped, not passed through

**Status:** accepted (a refinement for AI capabilities, [D173](D173-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md), was written on 2026-12-02 and withdrawn the same day: tools are built and run in Eneo, [D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md), so Clew speaks MCP to nothing and this rule stands as written; [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 6, 2026-12-11, says the same of the workbench and of a specialist's tools: an MCP server that gives an assistant capabilities is registered in Eneo) · **Date:** 2026-11-03 · **Area:** integrations

**Scope update, 2026-11-08.** This remains the native connector rule. [D81](D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md) adds a separate standard MCP service path for AI-enabled chat, without a Clew manifest; currently a prototype, not a production host.

**Decision.** A vendor's MCP tools are their contract. Default is a Clew adapter implementing the Clew
capability by calling them. Passing a foreign tool straight to the model is a per-tool allowlist entry with
a `scope` rule, never automatic.

**Why.** Same reasoning as D1 and D2, applied to MCP instead of OpenAPI.
