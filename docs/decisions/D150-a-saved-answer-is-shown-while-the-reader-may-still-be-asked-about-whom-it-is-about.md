# D150 · A saved answer is shown while the reader may still be asked about whom it is about

**Status:** provisional (Max Eriksson, product owner, 2026-11-27: a saved answer about a person is to stop being shown when the person is no longer the reader's to ask about, answer by answer and not by ending the reader's authority; accepted once an installation with real people has had a report change manager with answers about them saved) · **Date:** 2026-11-27 · **Area:** identity, assistant

**Decision.** An answer the assistant saved is shown again only while the reader may still be asked about everyone it
is about. The answer keeps who that is. Each time a conversation is read, Clew asks its own directory whether the
reader still stands to each of them as they did, and an answer that fails is withheld by itself: the conversation, its
questions and what was answered before it stand.

An example. In March Karin, who is Anna's and Bo's manager, asks which certificates Bo lacks and then which Anna
lacks, and both answers are saved in her conversation. In June Anna's employment names another manager. Karin is a
manager still, for Bo, so her own authority has not changed. When she opens the conversation the answer about Anna is
no longer sent. Her questions stand, and so does the answer about Bo. A new question about Anna was refused already
([D117](D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)).

Had she gone on with "Sammanfatta det i en mening", that answer goes with the one about Anna. It read nothing and
names nobody, and it was written with the answer about Anna in hand.

What an answer keeps:

1. **Whom the reads of the turn were about.** Every read the assistant makes in a turn tells whom it was about once
   the registry has resolved that: each person or unit the input named that the asker may ask about, by Clew's own key
   (a person's id, [D122](D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md); a unit's id), with the
   relations the capability admits. A read nested in another tells too. A key the asker may not ask about was never
   sent to the source and is not kept.
2. **The people the turn itself brought in.** A name the question wrote, a person the model looked up and the person
   whose page stood open are among the asker's reports and nobody else
   ([D115](D115-the-assistant-resolves-a-person-the-asker-names-and-hands-the-model-the-work-about-them-not-health-rows.md)), so each is kept as read under
   `managed`. A name the model looks up that may be several of them is told as each of their names, and each is kept.
3. **Whom the answers it was written with were about.** The model is handed the conversation's earlier answers, and
   what it writes may repeat any of them. So the answer of a turn that called the model is about whom every answer it
   was handed was about, whether or not it read anything itself, and also when the call failed or was stopped after it
   had started a work item: the item's draft is the model's. An answer that is already withheld is not handed, and
   adds nobody. A draft that keeps a value of an earlier draft in the conversation is about whom that answer was
   about; one whose every value was said anew is not.
4. **Whom the items it was given are about.** Given whole: a work item or a conversation the person pointed at, an
   open item the question named, and an item the answer drafted an action on. Given by its title, its state and its
   last day: the asker's work about the people the turn named or looked up, and the rows a read of the asker's own
   list of work answered. Read when the answer is saved: an item the turn started. Each person and unit such an item
   names is kept under the relation the asker stands in to them as the answer is written, the narrowest that holds
   (themselves, their manager, a colleague; a unit they lead, belong to, follow up). An answer that an item given
   whole holds, a card made from one, a conversation or a reply written in an item, adds whom it was saved as about;
   an item given by its title gave the turn nothing of what was replied in it. The items are read as the turn was
   given them, every copy of one that was, and whether or not the answer says more of an item than its title.
5. **Nothing of what was answered.** The record is who, never what: `access.about` on the saved message, beside the
   connectors, the capabilities and the authorization fingerprint it already kept. A person or a unit is one entry,
   under the relations every read of them admitted, so the five hundred an answer holds are people and units, not
   reads. Reads that share no relation leave none, and the answer is then never shown again.

When it is shown:

6. **Asked on every read.** A thread is read through one boundary (`threadAccess`), for the list of work, a
   conversation, the list of conversations and what a later turn's model is handed, and a request that changes a
   thread (set aside, reminded of, put back, a planning card's times drawn again, confirmed, undone or dismissed)
   answers with the thread as that boundary sends it, an item a draft is drawn on in a turn's response included. In
   such an answer, a reply that is not the person's to read under their authority today, made from a connector or a
   read they no longer have, is withheld the same way. There each answer's
   people and units are asked of the directory, once for all the threads of the read: the reader stands to a person as
   themselves, as their manager or as a colleague, and to a unit as one they lead, belong to or follow up, and the
   answer is sent only if that is one of the relations it was read under, for every one of them. A colleague is
   somebody a read by their user name would find: active, with a user name that nobody else holds. A person without
   one, and two rows that hold one name, are nobody a read could name.
7. **Withheld by itself.** An answer that fails is sent as its place in the conversation and nothing else: no text, no
   rows, no sources, no card and no record of what it read. The conversation, its questions and every answer that is
   not about the person stand. The page draws a line in the answer's place: "Svaret visas inte längre. Det handlar om
   en person eller en enhet som du inte längre får fråga om."
8. **With every copy of it.** A conversation's summary is the text of one of its answers, and is sent only as the
   text of an answer that is still shown, whatever message is the newest. A card made from an answer is Clew's own card
   and carries the answer's record: its summary, which is the answer's text, and its rows and button, which are the
   answer's sources, are withheld with it, and the list of a person's work hands a model no summary of such a card. The
   card's copy also keeps which reads and systems the answer was written from, so the card is closed to a model when
   the answer would be
   ([D122](D122-the-assistant-may-read-and-propose-whatever-the-person-who-asks-may-and-adding-a-model-is-answering-for-it.md)
   item 4). A card a
   source pushed keeps its own summary, rows and buttons, whatever was replied in it. A conversation names the
   systems that answered its first question as its source, and names Clew in their place once that answer is
   withheld. A reply written in a
   work item is the conversation's answer copied into the item, and the copy carries the record where the answer is
   about somebody.
9. **Not handed to the model.** A later turn's model is told that an answer stood there, as it is of any answer it may
   not have, and never what it said.
10. **Shown again when the relation is back.** Nothing is deleted. When the person reports to the reader again, the
    answer is sent as it was saved.
11. **Closed where Clew cannot tell.** A registry without the rule stands to nobody, and an answer written from an
    item that names somebody while the registry cannot say how the asker stands to anybody is kept as one about more
    than Clew can tell. An answer about more people than it can hold (500) is shown to nobody again, and so is one
    written with such an answer in hand. A directory that cannot be read fails the read; it is never taken as "show
    it".
12. **The turn's own answer is sent once.** What a turn answers with is what its reads allowed when they were made
    ([D117](D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)). This
    decision is about showing it again, so an answer about more than Clew can tell is read once, as the turn ends, and
    comes back withheld from the first read on.

The reader's own authority is still checked first, as before: a thread made under another unit, role or set of
capabilities is not shown at all. This decision adds the question that check cannot answer, since a report who gets
another manager changes nothing of the manager's own authority.

**Known limits.**

- Every answer the model writes after one about a person, in the same conversation, is about that person too, and
  goes with it, whatever it said. It does not stop within the conversation: each answer is written with the one before
  it in hand, and passes on whom that one was about. It stops only at an answer that is withheld, and a new
  conversation is not touched. This shows less than it could: Clew cannot tell which of the answers in hand a text
  repeats. Whom the answers in hand were about is taken from the twenty messages chosen for the model, before the
  prompt is cut to length, so an answer cut out of a long prompt still passes its people on.
- An item given to a turn whole ties the answer to everybody an answer in that item was about, also when the turn's
  answer speaks of none of it.
- A read that answers about people without being asked about them by key keeps nobody. A list of a manager's leave
  requests names the people in its rows, and the answer written from it is not tied to them.
- Work items pushed by a source are not asked again by this rule. A card about a person the reader no longer manages
  is closed when the source's next scan no longer returns it; one already handled stays readable under the reader's
  own authority.
- A person or unit a work item names whom the asker stands in no relation to as the answer is written is not kept. The
  item is the asker's to read under their own authority, and the answer says no more than the item does.
- A reply in a work item that is about somebody carries the authority it was written under with the record, as a card
  made from an answer does: the item is then shown only under that authority. No page writes such a reply today.
- A withheld answer carries none of its state. Where it held the newest draft of an action, an earlier draft of the
  same action in the conversation is drawn as the current one, and a card it drew may be drawn again under a later
  answer. Nothing of the person is shown by either.
- An answer another system's assistant wrote keeps nobody: Clew does not know whom it read about. A read a connected
  system makes back through Clew while it answers is checked as the person's, and is not counted among the reads of
  the turn that asked it: the call back does not say which turn it belongs to.
- A planning card's rows name a person by name and address and do not say whom they are about, so an answer that
  speaks of a proposed time, or of why somebody could not be given one, keeps nobody.
- What a question was asked with stays as asked, also when it names the person: its words, the labels of what it
  pointed at and of the page it was asked beside. They name a thing the asker had open and say nothing an answer said.
- A name in the question ties the answer to that person whatever the answer said. It is withheld with them, which errs
  on the side of showing less.
- An answer saved before this decision keeps nobody and is shown as before. The product is not launched, so there are
  none to bring forward.
- Each read of a thread with such an answer reads where the reader stands once, and looks up a colleague once for
  each person kept as one.

**Why.** A review of the change that made the reporting line explicit
([D147](D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md),
[D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)) found that a manager who keeps another report keeps the
same authorization fingerprint, and can reopen a conversation that holds a former report's competence. It was so
before those decisions too. The fingerprint covers the reader's unit, role, capabilities and units. Who reports to
them is not part of it, and should not be: it is another person's fact, and it changes far more often.

Two ways out were weighed. Changing the manager's fingerprint whenever a report is withdrawn is simple, and it signs
the manager out, hides every answer they have saved and ends their work in flight each time anybody leaves their
staff: for a manager of forty people that is every staff change. Asking again, answer by answer, withholds exactly
the answer that is about the person and nothing else, and gives it back if the person returns.

Clew's own key and not the user name, because a user name can be renamed and later given to somebody else
([D122](D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)): an answer kept by name would follow the
name to a stranger. The relations the read admitted and not only "managed", because a read that any colleague may
make, such as a phone number, is still the reader's to see when the person has another manager.

The registry tells whom a call was about, and no caller works it out, so that one rule decides both what a source is
sent and what is kept of it.

**Alternatives.** Deleting the answer when the relation ends: a person who returns would find a hole, and deleting on
a directory change that is later corrected cannot be undone. Hiding the whole conversation, as a change of the reader's
own authority does: the conversation is mostly about other things. Keeping the rows an answer drew and asking about
each: the answer's own text is the content that matters, and it has no rows.

**Refines.** [D117](D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md): who
may be asked about decides what is shown again, not only what is asked.
[D122](D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md): a saved answer is one more of Clew's own
records that names a person by id. The open question the review of pull request 156 left is answered by this record.

**Evidence.** `tests/unit/assistant-reads.test.ts` (an answer about a report is withheld when she gets another
manager, with the answer written after it and the conversation's summary, while the answer before it stands; a later
turn's model is handed the one answer and a line in the place of each of the others, and writes about nobody they were
about; they are shown again when she is back; an answer written from a work item keeps the item's people under the
relation that holds; a card made from an answer, with its rows and its button, under a later message too, and a
conversation whose newest message is not the one its summary repeats, and the source it names; a source's own card
with a like topic; an answer written with such a card in hand, the card closed to the model once its answer's read is,
and what the list of work hands a model of it; an answer written from the list of work; a registry that cannot say
how the asker stands; an answer about nobody is never asked about; more people than an answer holds, one person read
twice, and reads that share no relation; a registry without the rule), `tests/unit/threads.test.ts` (what a card's
copy keeps of its answer), `tests/unit/web-shown-latest.test.ts` (the page's latest response and the answer it
belongs to),
`tests/unit/asked-about.test.ts` (what a call tells of whom it was about, a read made inside another, a context that
carries something else in its place, how a reader stands to a person and to a unit by Clew's key, a report without a
user name, a report who gets another manager or leaves, a colleague without a user name or with one two rows hold, a
directory that cannot be read), `tests/unit/conversation.test.ts` (a person the question names, one the model looks up, every person a
looked-up name could be and the one whose page stands open; the answer that started a work item, and one written by
Clew after the model failed; an answer that only names an item by its title; work told by its title and the same
item pointed at; a withheld answer in what a set-aside and a reminder answer with, in what a use case with a store of
its own answers with, also under another authority, and in the item a draft is drawn on; a reply in a work item), and
`tests/a11y/answer.spec.ts` (the line in the answer's place at a wide and a narrow window).
