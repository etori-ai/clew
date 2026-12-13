# D163 · A text the person writes may be searched for at its source

**Status:** provisional (Oliver Borgström, 2026-12-03, asked for the place of a fault report to be searched among POB's places; built with unit tests on the loader, the use case, the assistant and the `servicedesk` connector, and the dialog's accessibility tests; accepted when a person has sent a fault report with a place found this way and the desk has received it; item 6 amended 2026-12-04 by D165) · **Date:** 2026-12-03 · **Area:** integrations, ui

**Decision.** Six things, in the connector protocol, the action's dialog, the assistant and the `servicedesk` connector.

1. **A `text` ask may name a `search`**: a read of the same connector that declares `model: false`, is about nobody and
   takes one property, `query`. It answers an `AskSearchOutput`: at most 25 `options`, each a `value` and a `label`, and
   `more` when there are others. The loader refuses anything else. The field is optional and the protocol's version stays 1.
2. **Clew searches while the person writes**, from two characters on, as the person (`POST /api/asks/search`, use case
   `search` in `apps/server/src/threads/usecases/asks.ts`). It is a POST so that what is written stays out of addresses
   and logs. Picking an answer writes its value. Anything else that is written is the answer as it is written, and a
   source that does not answer stops nobody.
3. **The assistant looks up what it passes on.** An answer given to a searched ask is searched for once
   (`withSearched` in `apps/server/src/assistant/index.ts`), for the model, so the administrator's switches hold. What is
   equal to one of the source's values or labels becomes that value. Any other answer stands, and the model is told so
   as D162's `notAmongSuggestions`, with the matches or, when nothing matched, without any: it asks the person which one
   is meant, or for another name or the address. A person who keeps their own words keeps them. The search is never a tool.
4. **The place of a fault report is searched** (`servicedesk.places`). With POB it is on where the installation says so
   (`POB_PLACES=on`), and the list is read once an hour. The text of the report carries the place's name. Where the
   installation names the case's fields for them (`POB_FAULT_PLACE_FIELD`, `POB_FAULT_COMPUTER_FIELD`), the case also
   refers to the place and to the computer: the place when what was sent is exactly one of POB's, the computer when it
   is exactly one of the reporter's own. A name two records share, the person's own words and someone else's computer
   are text alone, and a desk that does not answer in six seconds does not hold the report up.
5. **Every place is found, flats included.** The first build left out places that name a flat; the product's user said
   before it was finished that a municipality has and owns flats, and that all places must be found. Only a place POB has
   removed is left out. A place whose id is a number is called by its description. One POB has both under its name and
   under a number, with the same name in the same town, is one answer. Places that share only the name are told apart by
   their address.
6. **The unit is not suggested as the place.** D162 item 5 filled the place in with the unit the person is employed on.
   No unit of the trial persons' is a place in POB, and POB links no unit, person or computer to a place often enough to
   derive one (seen 2026-12-03: 77 of 10 713 organisations share a name with a place, 2 of the 102 people in one
   organisation have a place, 8 of its 52 computers). So the place is empty until the person says it, in the
   conversation or in the form. It was required, and the assistant asked for it, for a part of 2026-12-03; the product's
   user then decided that it is optional and not asked for.
   **Amended 2026-12-04 by [D165](D165-a-connector-may-take-the-persons-address-and-phone-number-to-fill-a-form-in.md)**:
   where a unit the person is employed on has the name of one of the desk's places, that place is filled in (several
   are a choice). A unit is still never sent as the place in its own right, and the assistant still never asks.

**Why.** D162 suggested the unit the person works on, which is a guess. POB has about 966 places in use in its test
environment (seen 2026-12-03), too many for the 25 suggestions an item carries, and the people who write need not know
how POB spells them. A map was considered and left: 416 of the places have no usable coordinates there.

**Replaces.** The place in item 5 of D162, which the fault report no longer suggests. It adds to D112 item 10 (what an action asks) and to
[D162](D162-a-source-may-suggest-the-answers-to-what-its-action-asks-and-the-assistant-is-told-what-a-draft-lacks.md),
which left a kind of ask whose options come from a read because every client would have to learn it. This is a text
ask still: a client that does not know `search` draws a line of text.
