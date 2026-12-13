# D166 · A view may have several choices, and a record's items open as rows do

**Status:** provisional (Oliver Borgström, 2026-12-04; built with unit tests and one source, the service desk's page of IT costs and the page of one service on it; accepted when a second source uses either, or a manager has used them on a real installation) · **Date:** 2026-12-04 · **Area:** ui, integrations

**Decision.** Two additions to a declared view (D38), one change to the service desk's page "IT-kostnader" and one new
page. The protocol stays version 1: every addition is optional.

1. **A view may declare two or three choices side by side.** `input.filters` is a list of two or three choices
   (`VIEW_FILTERS_MAX`), each a filter as
   [D156](D156-a-views-choice-may-take-its-options-from-the-answer-and-a-record-may-have-one.md) has it and bound to an
   input property of its own, drawn in the order declared. A view declares `filter` or `filters`, never both; no two
   controls bind the same property (`viewProblem` in `packages/connectors/src/views.ts`). `viewFilters` in
   `@clew/contracts` is the one reading of either. A choice with fewer than two options is not drawn, and changing one
   keeps the others in the address (`Controls` in `apps/web/src/components/views/view.tsx`). A record still declares
   choices only, never a text box.
2. **A record's items open a read and name an entity, as a table's rows do.** `items.open` (a `ViewOpen`, D35) and
   `items.subject` (a `RecordSubject`, D97 item 6) mean what they mean on a `table`: an item lacking a parameter does
   not open, the item's title leads to the entity, and the item's own read is then a link of its own. The loader holds
   them to the same rules (`openProblem`), and the people the items name are resolved to Clew's ids as a table's are
   (`subjectKeys`, D122).
3. **"IT-kostnader" is narrowed to a type of service too** (`servicedesk.costs`, input `kind`). The answer carries the
   types the units have, each with how many services it is (`kinds`), and the page draws the choice beside the cost
   centre's. Narrowed, the key figures, the bars and the rows are that type's alone. A type asked for that the units
   have none of stays a choice with none, so the page says what it is narrowed to.
4. **A row of "IT-kostnader" opens the service** (`servicedesk.service`, "IT-tjänst"): one service on one cost centre of
   a unit Clew signed the caller as manager of. Its key figures are the price for a month and a year, how many there
   are and for how many people, how many are registered to nobody (a link, D157, to the same page showing those alone)
   and, when any, how many are registered to someone who has left or belongs to another unit. Then a row each: whom it
   is registered to, by the desk's name (leading to the person in Clew where the desk's record carries their account),
   whether that person has left or belongs elsewhere and what is ordered, what the item is called (a computer's
   name), its model and, for a thing, its serial number (read as a person's list of services reads them, and never the
   desk's own id for the item), since when and the price. Those who have left come first, those registered to nobody last. A registered row opens that person's
   services on the unit (`servicedesk.holder`), where the manager orders them ended or moved. The page can show all,
   only those registered to a person or only those registered to nobody (`who`). A unit, cost centre or service the
   caller does not have is not found, in the same words as each of the others.

**Why.** Oliver Borgström asked, as a manager, to filter "IT-kostnader" by its categories, and to click a row to see
more: every count, whom the services are registered to, and which are registered to nobody. The categories are the
types of service the page's bars are already drawn by. The page had one choice (the cost centre, D156) and a record
could declare one, and a record's items opened nothing: the page could say there were two laptops with nobody
registered, and not which.

*Why a list of choices, and not a second view kind or a page per type.* The narrowing is the same kind of thing as the
cost centre: a property of the page's own input, checked by the source as any input is. A page per type would be a row
of another page, as the cost centres were before D156, and the person asked for the choice on the page. `filter` stays
as it is, so no manifest changes.

*Why three at most.* Choices are read side by side under a title or above rows; past three they wrap into a form, which
is what a search box bound to another input is for.

*Why the item's open and subject are the table's.* An item of a record is drawn as a table row (D130), and the reader
expects a row that names a person to lead to that person and a row with more behind it to open it. Two meanings for the
same declaration would be two things to learn.

The page names people, as "IT-kostnader per person" and "Slutat eller bytt enhet" do, to the manager who pays for them
(D151 item 5); its heading is the service and never a person (D151 item 10).

**Replaces.** Nothing. It adds to [D156](D156-a-views-choice-may-take-its-options-from-the-answer-and-a-record-may-have-one.md)
(a record's choice, now choices), [D38](D38-views-are-declared-by-connectors-and-drawn-by-clew.md) (what a record's items
may declare) and [D151](D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md) (the service desk's
pages).
