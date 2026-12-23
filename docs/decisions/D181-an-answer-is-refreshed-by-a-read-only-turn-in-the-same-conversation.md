# D181 · An answer is refreshed by a read-only turn in the same conversation

**Status:** provisional (product owner, 2026-12-22: "bygg resterande steg" after the open item "Uppdatera svaret" was listed to them; built with unit tests on the memory adapters; accepted when a person in an installation has refreshed an answer whose reads had changed and one whose source did not answer) · **Date:** 2026-12-22 · **Area:** product, assistant

**Decision.** A person may ask for a fresh answer to an earlier answer of Clew's own assistant ("Uppdatera svaret"). It
is a new turn in the same conversation, and the server lets it do nothing but read.

1. **A new turn, tied to the answer.** The new answer and its question carry the message id of the answer the person
   refreshed (`MessageMeta.refreshOf`). The earlier answer keeps its text, its time and its reads.
2. **It only reads.** The turn's runner refuses every capability that is not a read, and every start, before the
   registry is reached, whatever the model asks for. The model is also not offered anything else: no propose, prepared
   action, filled-in action, tool start, consult or handover, working material, reminder, standing task or note. The
   router, when it answers, does not take the fixed questions, one of which may write a proposal card.
3. **It carries the question's words and nothing that came with them.** No chip, file, open page or open thing. The
   model hears the conversation as it stood before the question was first asked, each earlier answer checked under
   today's rules, and is told the person's notes as on any turn. It never hears the answer it replaces, nor what was
   said after it, so it cannot answer from them. A refresh of a refresh goes back to the first question.
4. **Authority is the reader's, now.** The conversation is read and every read is made as the person, under the
   authority they have when they press. A conversation they may no longer read is refused as one that does not exist.
5. **One key is one turn.** The request carries a turn key as a question does (WD-L3). A double click or a retry is
   answered with the turn already running or written. The key is bound to the answer it refreshes: used for another
   answer, or for the same words asked as a question, it is refused.
6. **One rule says which answers can be refreshed.** `refreshRefusal` in `@clew/contracts` is pure. The server refuses
   by it, in Swedish, before anything is asked, and the page hides the button by it. Refused are: a message that is not
   an answer in a conversation; an answer another system's assistant gave, took part in or handed back; an answer whose
   point was an action, a proposal, a tool start or something written for the person; one whose question came with a
   chip, a file or an open thing, or that was computed on working material; and one that keeps no read that answered,
   which includes every answer written before reads were kept.
7. **A failed refresh changes nothing.** When the model does not answer, when no read answers, or when the person stops
   it, no message is written. The router does not answer in a model's place. It refreshes only an answer written
   without a model, for a person who has none.
8. **Only a person's press starts one.** No read, list or opened fold does.
9. **The audit row says so.** The turn's `conversation.replied` row, or `conversation.failed` or `conversation.stopped`
   when it ended without an answer, holds `refresh: { of: <message id> }` beside its reads and their counts, and no
   word of the question or of either answer.
10. **The button stands with the mark.** "Uppdatera svaret" is drawn beside "Ändrat sedan svaret" over the rows of the
    read that changed, under "Underlag" on Start and on the conversation's page, and only where `refreshRefusal` is null
    and no later answer in the conversation is already this one's refresh (`refreshOf`). An answer that has been
    refreshed keeps its mark and its line, which are still true of it; the newest answer of the chain is the one to
    refresh. This is the page's rule and not a refusal of the server's. Where the pressed button still holds the focus
    when the new answer arrives, the focus goes to the conversation's box, since the button goes.
    An answer with no detected change offers none, and the pane beside a page, which draws no reads, has none. It is
    disabled while a turn is running. After a refresh that failed, the next press on the same answer carries the same
    key, since the first may have been written after its stream broke.

**Why.** An answer's words stand as written while the reads under it are made again, so "3 frånvarande" can stand over a
read that now counts 4. The page says that it has changed (D138 item 9), and the person needs a way to an answer that
holds. Rewriting the answer would hide what they acted on. Sending the first request again as it was could prepare or
start the same thing twice.

**Considered.** Carrying the chips and the open thing along, resolved again: the thing may be gone, closed or another
version, and the person does not see it as they press. Refusing and asking them to put the question again is honest.
Letting the router answer when the model fails: its answer is of another kind and would stand as the newer one.

**Consequences.** An answer asked beside a page about a thing cannot be refreshed. Nor can a follow-up in a
conversation asked beside any page: the stored digest covers the page and the open thing together, and does not say
which it was. Reads that the source logs are logged again, as for any question.

See [current status](../reference/status/assistant.md#a-refreshed-answer) and
[D138 item 9](D138-the-corners-fraga-ai-opens-the-assistants-pane-a-card-in-the-shells-column.md).
