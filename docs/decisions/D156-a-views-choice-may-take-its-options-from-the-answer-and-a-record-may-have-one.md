# D156 · A view's choice may take its options from the answer, and a record may have one

**Status:** provisional (Oliver Borgström, 2026-11-30; built with unit tests and one source, the service desk's cost pages; one source was written for it and no second has asked, which D100 wants before the catalogue grows; accepted when a second source uses it or the choice has been used by people on a real installation; item 3 extended 2026-12-04 by D166: a view may declare two or three choices, `filters`) · **Date:** 2026-11-30 · **Area:** ui, integrations

**Decision.** A declared view's `filter` (D38), the one choice a person makes above a view's rows, changes in three
ways. The protocol stays version 1: every addition is optional.

1. **The options may come from the answer.** A filter declares `options`, two to six choices that are the same for
   everyone, as before, or `optionsFrom`, the output property that holds the choices for this reader: an array of at
   most 50 `{ value, label }` (`VIEW_CHOICES_MAX`, `ViewChoiceSchema`, `viewChoices` in `@clew/contracts`). Never both
   and never neither; the property is in the output schema (`viewProblem` in `packages/connectors/src/views.ts`). Clew
   reads the carried choices as what they must be (text, each value once) and draws no control for fewer than two.
2. **A choice may send nothing.** `all` is the Swedish label of a first choice that leaves the input property out, so
   the read answers everything ("Alla kostnadsställen"). It is the choice when the input names none.
3. **A record may have the choice.** (Since
   [D166](D166-a-view-may-have-several-choices-and-a-records-items-open-as-rows-do.md), a view may declare two or three
   choices side by side, `filters`.) A `record` view may declare `input` with a `filter`, never a `query`. On the
   record's page it stands under the title, over the key figures it changes (`Controls` in
   `apps/web/src/components/views/view.tsx`, drawn by `tool.tsx` in the page frame's `below`), with Astryx's
   `Selector` as a register's choice has. Choosing rewrites the address in place, as a register's choice does, so one
   step back leaves the page and a reload keeps the choice.
4. **What is chosen is input like any other.** The browser sends what the address says, so a source checks the value as
   it checks every input: the service desk answers a cost centre only when it belongs to a unit Clew signed the reader
   as manager of, and anything else is unknown.

**Why.** Oliver Borgström asked for a filter on the cost centre on the page of IT costs. A manager of several units
gets one page over all of them, and could narrow it only by going to another page ("IT-kostnader per enhet") and
opening a row. Asked whether the narrowing should be rows of that overview, which today's rules allow, or a choice on
the page itself, he chose the choice on the page.

Two rules stood in the way. A record had no controls at all, since a record was one thing with nothing to choose. And a
filter's options were fixed in the manifest, two to six of them, because a filter was a state every reader shares
("Öppna", "Avslutade"). Which cost centres a manager has is known only when the read is answered for them, and one
unit read had ten.

*Why the answer carries the options, and not a read of their own.* The read already knows the reader's units when it
answers, so the options cost nothing more and cannot disagree with the rows. A separate read for the options would be a
second call for every page and a second place to check scope.

*Why at most fifty.* A choice is read down a list. Past that a person needs to search, which is a text box bound to
another input, and the source can narrow the options by what else the input says.

*Why this is within the vision's line.* The catalogue of view kinds is still closed (D100): no kind is added, and
neither a block nor a layout. A filter was already what a person may choose above a view; this lets its options be the
reader's own and lets the one view kind that had no control have this one.

**What it does not do.** A record still has no text box. A view still has one choice, not several. The options are not
searched or grouped. The model is not told the choices: a read made for the assistant takes the same input.

**Replaces.** Nothing. Amends [D38](D38-views-are-declared-by-connectors-and-drawn-by-clew.md), where a
filter's options are declared in the manifest and only a table or a list has one. It is the first addition to a view's
presentation fields since [D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md) closed the catalogue,
made on one source's need at Oliver Borgström's word.
