# D162 · A source may suggest the answers to what its action asks, and the assistant is told what a draft lacks

**Status:** provisional (Oliver Borgström, 2026-12-03, after trying the fault report to the IT service desk through the assistant with a model in the development stack: the form requires the computer's name and the place, the model did not always look up which computers the person has, and it never asked for the place; built with unit tests on the registry, the assistant and the `servicedesk` connector, and the dialog read in the development stack against POB's test environment; accepted when a person with several computers or several employments has reported a fault through the assistant with a real model and the desk has received it) · **Date:** 2026-12-03 · **Area:** integrations, ui

**Decision.** Six things, in the connector protocol, the assistant, the work item and the `servicedesk` connector.

1. **A work item's action may carry what its source suggests for the asks the person meets on it** (`suggested` on
   `ThreadActionSchema`, `AskSuggestionSchema` in `packages/contracts/src/index.ts`): for a property, either the one
   answer (`value`) or the 2 to 25 answers the person may mean (`options`, each a `value` and a `label`;
   `ASK_OPTIONS_MAX`). The registry's `draftProblem` refuses a suggestion on a read, for a property the action does not
   ask the person for (its own `input` answers it, or the capability has no such ask), with both or neither of `value`
   and `options`, or with an option named twice. The field is optional and the protocol's version stays 1.
2. **One answer fills the ask in.** The action's dialog opens with it (`openDialog` in
   `apps/web/src/components/work/card.tsx`, through `suggestedAnswers`), and the assistant's draft takes it where
   neither this turn nor an earlier draft of the same action said anything (`standingDraft` in
   `apps/server/src/assistant/drafts.ts`). It never replaces what a person or the assistant said, it is checked as the
   decision checks an answer (`answersOf`) and left out when it does not pass, and it stays an answer in the form: the
   person can change it, and the execute validates what is sent as before. A source that wants a value fixed puts it
   in the action's `input`, which removes the ask ([D112](D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md)).
3. **Several answers are a question, and nobody chooses for the person.** Nothing is filled in. A `text` ask is drawn
   with the answers under it as the field gets the focus (`SuggestedField` in
   `apps/web/src/components/work/action-dialog.tsx`, Astryx's `Typeahead`): picking one writes its value, and whatever
   else is typed is the answer as it is typed, because a source does not know every answer (a computer handed out
   today, a room). Any other kind of ask is drawn as its kind says. A source sends at most 25 (`ASK_OPTIONS_MAX`) and
   says when it knows more (`more: true`), which the field and the assistant both pass on.
4. **The assistant is told what the draft holds and lacks.** A propose the model calls answered only that a work item
   was started. It now also answers `filledBySource` (the asks the source filled in, with the value), `missing` (every
   ask that is required, or that the source has options for, and still has no answer, with the options as
   `chooseBetween`) and `next`, which tells the model to ask the person and call the propose again with the answer,
   never to guess (`begin` and `MISSING_NOTE` in `apps/server/src/assistant/index.ts`). The values are what the propose
   answered for this person, under their scope; the audit rows name the asks that were drafted and never a value. With more than eight answers the model gets them as `chooseAmong`, to match what the person says and not
   to list. An answer said as one of the source's, by its value or its whole label, is that value; any other answer
   stands and is told to the model as `notAmongSuggestions`, in case the person meant one of them.
5. **The fault report suggests the person's own computer and where they work.** `servicedesk.reportFault` answers
   `computer` from what the desk has registered to the reporter (`listEquipment`: items whose kind is a word for a computer, never a screen or an accessory,
   named by the designation the desk wrote on them, else the inventory number) and `place` from the unit
   the person is employed on, or the units when there are several (the manifest sets `assignments: true` when the
   fault report is declared, [D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)). One is a
   value, more are options, the first 25 and that there are more. A report for someone else's computer suggests nothing, and a
   desk that cannot say what the person holds suggests no computer: the report is prepared all the same. Since 2026-12-03 the report is one for IT in general and
   asks as little as possible, as the product's user decided: what is wrong is required, the computer's name and the place are
   optional, and nothing is categorised, which is the desk's handlers' to do. The computer is suggested only where the
   assistant says that the fault is in the person's own.

6. **A suggestion is the source's each time, never kept as said.** A propose that is one work item whatever it was
   given (`same: 'topic'`, what the assistant starts) and is asked again while its item is open brings the item up to
   date with what it answers now: title, summary, rows with the person's own selection, actions and deadline, with a
   `thread.refreshed` audit row in the same transaction (`broughtUpToDate` in
   `apps/server/src/threads/usecases/started.ts`). An item whose decision is under way is left as it was decided, and
   a propose that answers the same writes nothing. Once an item has been sent and the source has not said how it went
   (pending, running or unknown), a new request is an item of its own, which follows it on the topic (seen 2026-12-04: a
   fault report POB never confirmed took every later report, and the assistant said a draft was shown when none could be). The assistant's draft says which of its values the source
   suggested (`fromSource` on `DraftSchema`), and a later draft keeps only what was said (`saidIn`), reading the
   suggestion from the item again. So a report that turns out to be about someone else's computer loses the
   reporter's own computer and workplace, in the form and in the draft.

**Why.** The fault report asks for three things and the person had told the assistant one. Leaving the rest to the
model was tried first: `servicedesk.mine` was opened to it as a read, and the tool's description said to look the
computer up. A model follows that some of the time, and it helps nobody who fills the form in by hand. The source
knows the answer in the commonest case, one computer and one unit, so the source says it, and Clew, not the model,
decides when there is a choice to put to the person.

The limit was eight at first, chosen for what a sentence can list, and past it nothing was suggested and nobody was
told. The first person with several computers met it (a rule that also counted screens found 25 items), and it read as
the function not working. Listing is the assistant's concern, so eight stays there; the field takes 25, and what is cut
is said.

Four alternatives were weighed. A closed list in the form was tried in thought and left: a person must be able to name a
computer the desk has not registered. A new kind of ask whose options come from a read would need every client of an ask
to learn it. Putting the value in the action's `input` would send it without the person seeing a field to change, which is wrong
for a guess. Letting the assistant pick the first of several would file a fault on the wrong computer without anyone
having said so.

Item 6 came from reading the first build: an open item kept the actions of the first request, so a person who said
"it is my colleague's computer" in the next turn still had their own computer in the draft, twice over, on the item
and in the earlier draft's values. A scan already replaces an open item's actions with the source's current ones
(`refresh.ts`); a propose asked again now does the same.

Two things are assumed and said in the connector's README: that a desk's word for a computer ends in "dator" or "datorarbetsplats",
and that the name of the unit a person works on is a useful answer to "where is the computer". A unit is not a room;
the person reads the field before sending and the desk reads the case.

**Replaces.** Nothing. It adds to D112 item 8 (what the assistant drafts) and to
[D151](D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md) (the fault report).
