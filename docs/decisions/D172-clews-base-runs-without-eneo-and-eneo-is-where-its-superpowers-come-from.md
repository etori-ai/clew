# D172 · Clew's base runs without Eneo, and Eneo is where its superpowers come from

**Status:** provisional (product owner, 2026-12-02; the reading is chosen and nothing is built on it; narrowed the same day by [D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md): the functions built into Clew of item 1 and the tool runtime as Clew's component of item 5 are set aside, see "Since" below; item 5 taken up again 2026-12-11 by [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md), for the tool runtime behind a connector; accepted when an installation without Eneo has run the base, and one feature that needs Eneo has said so there instead of failing) · **Date:** 2026-12-02 · **Area:** product, integrations

Written on 2026-12-02 under the working number D161. Renumbered D172 on 2026-12-07, when `main` had come to hold
another D161 and the numbers up to D171 were taken on the branches stacked on this one; the number is taken from the
index on the day the record lands on `main`, by [D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Decision.** [D14](D14-clew-stands-alone-eneo-enhances.md) is read as a rule about what an installation needs, not
about every feature.

1. **The base runs on Clew's own stack.** Sign-in, Att göra and work items, connectors and their views, entrances
   with their pages and items, and the functions Clew has built in need no installation of Eneo and no model.
2. **Clew's own assistant needs a model endpoint of any kind**, as D14 and [D8](D08-every-action-works-without-the-model.md)
   have it. Without one the pages work and the assistant is not offered.
3. **Eneo's capabilities are features an installation may lack.** Assistants with knowledge, Skills as the
   instructions of an app, Flows, retrieval over documents, apps and services reach Clew through Eneo's connector.
   Where Eneo is absent, disabled or down, such a feature says that it is not available; nothing else fails. A
   feature of this kind may be built although it does nothing without Eneo.
4. **What stays as D14 has it.** Nothing in the repository imports Eneo or calls it to build or to test, and the
   unit suite runs without it. Eneo reaches Clew through a connector, registered as any other.
5. **A component is not an installation.** A component that Eneo's project builds and Clew ships in its own stack
   is a dependency on that component, pinned, with its licence recorded in `docs/reference/licences.md`, and not on
   Eneo. The tool runtime is the first: the product owner decided on 2026-12-02 that Clew's first two built-in
   functions, a PDF from a template and a filled Word template, are built on it. What the component lacks for Clew
   is changed in the component, not worked around in Clew.
6. **Eneo may be a feature's first source** when what Clew reads is an open standard or the connector protocol, so
   that another platform can answer the same thing.

**Why.** The product owner, 2026-12-02, shown D14 as an obstacle to building on the tool runtime: "den känns lite
hårt formulerad. Syftet här är att clew i grundutförande ska kunna köras utan eneo, men så klart kommer eneo att stå
för en stor del 'superkrafter' till clew." D14's own reason is the same: "A municipality must be able to run its
start page without a second large system." Read as "nothing may depend on Eneo", the record would keep out every
feature whose value is Eneo's, which was never its purpose; and it would treat a shared open-source component as if
it were the platform.

**Not established.** How a feature says that it is not available, place by place. Where the tool runtime lives: in
Eneo's repository, where it is built today, or as a project of its own that both use. Which of its versions Clew
pins.

**Replaces.** Refines D14; nothing in it is withdrawn. `docs/vision.md` says under "Standalone, enhanced, never
dependent" that nothing in the repository "fails when Eneo is absent". That sentence stands, read with item 3, and is
reworded when this record is accepted. The reasoning is in
[a system design for entrances](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md),
section 14.

**Since.** On 2026-12-02 the product owner chose that Eneo makes and runs everything a model or a template touches
("Eneo är ju också vår produkt så att om vi vill nyttja eneo mer så är det fine"; [the review of the entrances against Eneo](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 9).
Items 2, 3, 4 and 6 hold and are what that direction rests on. Two things are set aside until an installation
without Eneo asks for them: "the functions Clew has built in" of item 1, and the tool runtime as the first component
Clew ships, of item 5. A PDF from a template and a filled Word template are built and run in Eneo, and an
installation without Eneo has no tools.

On 2026-12-11 the product owner took item 5 up again for one thing ([D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 5): computing on a file a person hands
the assistant is a base function, so Clew ships its own instance of the tool runtime, pinned and with its licence
recorded, behind a connector of its own. It makes no tool and renders no document; those stay in Eneo. Item 3 then
reads: without Eneo an installation lacks tools, specialists and Eneo's knowledge, and nothing else.
