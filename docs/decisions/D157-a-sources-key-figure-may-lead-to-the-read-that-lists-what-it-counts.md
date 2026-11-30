# D157 · A source's key figure may lead to the read that lists what it counts

**Status:** provisional (Oliver Borgström, 2026-11-30; built with unit tests and one source, the service desk's cost page; one source was written for it and no second has asked, which D100 wants before a presentation field is added; accepted when a second source uses it or people have used it on a real installation) · **Date:** 2026-11-30 · **Area:** ui, integrations

**Decision.** A key figure a source answers (`MetricSchema` in `packages/contracts/src/presentation.ts`, drawn by
`MetricView`) may carry `opens`: a read of the same connector, the input it is asked with, and a title. The figure's
tile is then a link to that read's page, the whole tile, with an arrow beside its label, as Clew's own key figures are
(`KeyFigure`, D130 item 9). The field is optional, so the protocol stays version 1.

1. **Only a read of the same connector is followed.** The page builds the link only when the capability's name begins
   with the id of the connector whose view it is drawn in (`figureHref` in `apps/web/src/components/views/view.tsx`),
   whatever the answer says. A figure that names another connector's read is drawn as a figure without a link.
2. **The link is an address like any other view's**: `/tools/<capability>` with the input and this page as the way
   back, so Back returns to the figure. The read is made as the person, and one the person may not open is the page
   "Verktyget finns inte", as for any address.
3. **The input is the source's**, at most twelve properties. It is input like any other: the read checks it as it
   checks what a person types.
4. **Where there is no page to link from** (a figure under an answer in a conversation, where the view is drawn without
   a way to write an address) the figure is drawn without a link.

**Why.** The service desk's page of costs said "Slutat eller bytt enhet: 66 219 kr, 15 personer", and the services it
counted were two pages away, behind a menu and a list of every person. Oliver Borgström asked why the page that says
there is something to act on does not lead to it, and chose that the figure does. Clew's own figures already lead to
the page of what they count (Hem, Personal, Läget); a source's could not, since a metric was a number with its words
and nothing else.

*Why on the figure, and not a link in the record.* A record has no links, and a line of text that names another page
is not one. The figure is the thing that says there is something to open, and the tile is already a link where Clew
draws it itself.

*Why the same connector only.* A row of a view opens only a read of its own connector (D35); a figure follows the same
rule, so no source can send a person to another system's read with input of its choosing.

**What it does not do.** A figure does not open an address outside Clew, an action, or a page that is not a read. A
series and a record's facts still have no links.

**Replaces.** Nothing. Amends [D38](D38-views-are-declared-by-connectors-and-drawn-by-clew.md) and the semantic views of
[D79](D79-semantic-views-and-versioned-document-review.md) where a key figure is a value only. With
[D156](D156-a-views-choice-may-take-its-options-from-the-answer-and-a-record-may-have-one.md) it is the second addition
to a view's presentation since [D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md) closed the catalogue,
made on one source's need at Oliver Borgström's word.
