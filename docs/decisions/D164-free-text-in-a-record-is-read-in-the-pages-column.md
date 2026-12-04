# D164 · Free text in a record is read in the page's column

**Status:** provisional (Oliver Borgström, 2026-12-04, asked for a case's page to be laid out better and chose the text in the column with the facts beside it; built with the `servicedesk` and `supportmanagement` case pages and checked in the browser against POB's test environment; amended the same day, on the same request, with a divider between the entries of a text and with the case's comments in its history; accepted once a person has used a case page with a screen reader) · **Date:** 2026-12-04 · **Area:** ui, integrations

**Decision.** A view's field may have the format `long-text`: free text of more than a line, such as a case's
description or the desk's latest reply.

1. **On a record's own page** (a `detail` or a `record` opened as a page of its own, D126 rule 1) each `long-text` field
   is a section in the page's column: its label as a heading, then the text with its line breaks kept. The record's
   other fields stand beside it in the panel "Uppgifter", or above it where the window is narrow, as on a work item's
   page. A field with no value is left out.
   A text that holds several entries, such as the messages written on a case, has a line of only `---` between each
   entry and the next (as in Markdown). There the page draws a divider (Astryx `Divider`), so where one message ends
   is seen and not guessed at. The line is part of the value: anywhere else it stands as written.
2. **Anywhere else** (the side panel, a row, under an answer, what the model reads) it is drawn and read as `text`.
3. **The contract** is `ViewFormat` in `packages/contracts`. The field is optional, so the protocol stays version 1. A
   client that does not know `long-text` draws it as text.
4. **The case pages use it.** `servicedesk.request` marks Beskrivning och kommentarer and Senast från servicedesken,
   with Rubrik. `servicedesk.errand` and `sm.errand` mark Rubrik and Beskrivning. Beskrivning och kommentarer is the
   case's history, oldest first, each entry apart from the next: what it was reported with, what was added later, and
   the person's comments from Clew among them. A separate field with the person's latest comment was dropped the same
   day: a comment written before Clew signed its comments stood in the description, the next one beside it.

**Why.** A case's page listed everything as one column of labels and values. The person came to read what the case
says, and that was the last thing on the page, squeezed into a value cell. Clew cannot guess which fields are free
text: a long value is not always prose. So the source says it.

**Adds to.** [D38](D38-views-are-declared-by-connectors-and-drawn-by-clew.md) item 1, the closed list of formats. The
list of view kinds ([D100](D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md)) is unchanged.
