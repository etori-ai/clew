# The answer on Start and the way to Min AI: a UX review of the flow · 2026-12-18

Asked by the product owner on 2026-12-18, with two screenshots of the development stack: the flow from a question on
Start to its conversation in Min AI is hard to read as a user. "What do the cards actually mean? 'Visa i samtalet' is
unclear." Wanted: a review of the flows, drawn in Claude Design. Later the same day the product owner added the
findings of a second test session, whose brief was to make it obvious how a conversation continues on Start and to show
what an answer rests on where the answer stands, with staffing, leave applications, budget and a question across
several systems as the cases to present better.

The canvas is "Clew · svaret på Start och vägen till Min AI" (https://claude.ai/artifact/Pz24U3icKYhcHPvWUHZKUf): two
boards of the application as it is today (screenshots with numbered marks) and seven boards of a proposal, rendered
from the application's own components by the renderer in `.claude/canvas-apps` (board `app/boards/Svar.tsx`). It is a
proposal. Nothing of it is built, and this review changes no code.

The product owner confirmed the direction the same day ("Ja, rätt riktning"): what an answer rests on is shown in the
answer, and the line for a follow-up stands under it. The five questions under "Open, for the product owner" were not
answered with it. The first step was then asked for and built the same day: the card takes the line's place on Start
with the follow-up line and "Ny fråga" at its foot (`apps/web/src/pages/start.tsx`,
`apps/web/src/components/hem/answer.tsx`, specs in `tests/a11y/hem.spec.ts`; recorded as a dated amendment to D138
item 9). The second step followed the same day ("Bygg steg 2"): in the card on Start the line of calls and the row
"Visa i samtalet" are gone, and under the answer stands "Underlag", with the view the turn recorded as a fold that is
open and read as the person, every other read as a row with its system and its count, and the cited sources (a room
`card` of `AssistantTurn` in `apps/web/src/components/conversation/conversation.tsx`, `otherReads` in
`apps/web/src/start-answer.ts`; amendments to D138 item 9 and D141 rule 10). It draws only what a turn records today,
so three things in the proposal are still not built: a read other than the one view cannot be unfolded, two reads of
one capability for different days are one row, and a row's count is in rows where the board has the list's own noun.
Every read recorded for itself was built on 2026-12-21 ("Bygg steg 3", D138 item 9's third amendment): an answer
keeps each read with its input where the read declares a view, and "Underlag" on Start draws each as a card that
unfolds, the recorded view first and open, the others read only when unfolded. "Ändrat sedan svaret" was built the same day
(D138 item 9's fourth amendment): a badge and one line over a read's rows, on Start and on the conversation's page,
only where the answer's count and today's are of the same read by a connected system. A person's name in a row, the
conversation page's other changes and "Uppdatera svaret" came on 2026-12-22, below.

On 2026-12-22 the rest of the web side of step 2, and step 6, were built (D138 item 9's fifth amendment): the
conversation's page draws "Underlag" by the card's own mapping for an answer that kept its reads, and passes Min AI in
its trail; a row that names a person by key says the name the reader may see; the menu of models is drawn only where
there is a choice; a read offers a way out only where its page holds more; on Start the exchange before the newest one
stands folded over it; and "Till följdfrågan" gives the focus to the field at the card's foot, since no slot of
Astryx's docks a field to a card without covering the board under it. Tests: `apps/web/tests/start-answer.test.ts`,
`apps/web/tests/subject-names.test.ts`, `tests/a11y/hem.spec.ts` and `tests/a11y/answer.spec.ts`. No manual pass with a
screen reader has been made. The same day steps 4, 5 and 7 followed: "Uppdatera svaret" beside "Ändrat sedan svaret"
(D181); a row that says which other read under the answer names the same person by key; a read that holds nothing told
apart from one that could not be read, which can be read again where it stands; and the budget as one group of key
figures. "N träffar av M" is not built, since no source answers M, and no line sums the reads up.

The same day the gap in finding 3 was closed in the HR fixture, on the product owner's word after the second review:
`hr.whoIsOn` declares a table of the day's shifts and a new read, `hr.absentToday` ("Frånvarande i dag"), a table of
the absent, both with `modelReads: 'summary'`, so the model is handed how many and that they are shown, and the
browser shows the names to the person who may see them (`connectors/hr`, a test at the model's boundary in
`tests/unit/conversation.test.ts`). Asked on Start before the fix, the model's answer named the three absent people
with their reasons. The development stack serves the old manifest until the HR container is restarted and an
administrator approves the changed manifest. Both were done on 2026-12-21 on the product owner's word, and the fix was tried in the browser: the answer on Start names nobody and says how many rows each view holds, the manager sees the names in the view, and a colleague sees "En kollega". It also showed what step 2 leaves: the read the question was about, "Frånvarande i dag", was the row that cannot be unfolded, with no way to it from the card. The second
review's audit of other reads that hand a model a person's name is in this change's report, not acted on.

## What was looked at

The question "Är det några sjuka idag?" asked as `hillevi` on Start in the development stack, on branch
`codex/clew-architecture`, then followed through both doors to the conversation's page and to Min AI's list. The code
read beside it: `apps/web/src/components/hem/answer.tsx`, `apps/web/src/start-answer.ts`, and `NeedsRoom`, `ViewEmbed`,
`FoldedCard` and the calls in `apps/web/src/components/conversation/conversation.tsx`. The second session's six cases
(invoices, absence against staffing, leave, budget, room 4B, calendar) were taken from its notes and not asked again.

## What the cards are today

- **The card under Start's line** is the newest question and answer of a conversation, which is kept under Min AI
  (D138 item 9).
- **The grey row inside it** stands for a view the answer names: a table read from a connected system. Start draws only
  its title and a count, with the button "Visa i samtalet".
- **The card under the answer on the conversation's page** is that view, read again from its source as the person each
  time the page opens (D38). The text above it is the answer as it was written.

## Why "Visa i samtalet" reads badly on Start

The row was written for the assistant's pane beside a page (D141 rules 7 and 10), where a table has no room and where
the pane first says in plain words what a conversation is. Start's card draws the answer with the pane's parts
(`room="pane"`), so the row appears in a card that is as wide as the page and has said nothing about conversations.
The button beside it was renamed from "Öppna som samtal" to "Öppna i Min AI" (D176 item 10); the row kept "samtalet".
Both lead to the same address. A person who asked in a line on Start has not been told that the question became a
conversation, or that conversations live in Min AI.

## Findings

On Start:

1. The line over the question is the titles of the views that were read, joined with "och" (`answerEyebrow`). One of
   them is phrased as a question, so the line reads as a sentence: "Svar · Vem är på plats i dag? och Frånvaro som nått
   lönesystemet".
2. "2 verktygsanrop" and the calls in monospace are a developer's words. Two rows further down the page says "Mina
   verktyg", which means something else. `ChatToolCalls` takes a `label`; a written answer passes none (an answer on
   its way passes "Assistenten arbetar · N steg").
3. The answer says how many are away and never who. The read the answer rests on, "Vem är på plats i dag?", is drawn
   nowhere, on Start or in the conversation: a turn records one view (`MessageMeta.view`), and here it is the other
   read. Corrected the same day, after a second review: this finding first said the model is given no names (D97
   item 7, D115), and for this read that is wrong. `hr.whoIsOn` declares no view, so `modelReading`
   (`packages/connectors/src/reading.ts`) hands the model the read's generic output, and for a manager the fixture
   answers with the absent people's names and reasons and the names on duty (`connectors/hr/connector.mjs`). That the
   answer named nobody was the model's wording, not a rule at work. Read in the code; no test at the model's boundary
   was run.
4. The grey row does not say that it is a table, shows nothing of it and counts in "rader", where the conversation's
   card uses the view's own noun ("1 sjukanmälan").
5. "Visa i samtalet" and "Öppna i Min AI" are two buttons with two names for one destination. The row's icon means
   "enlarge", and the button navigates.
6. "Svar från gpt-6-luna" names the model. The time and the model on the card were the product owner's own choice on
   2026-11-20 (the comment in `AssistantTurn`), so this one is a question back, not a fault: does the model's name help
   the person on Start, or only on the conversation's page, where the model is chosen?
7. The line to ask stands over the answer and looks as it did before the question ("Vad vill du göra?"). It already
   sends the next question into the same conversation while the card stands, and nothing says so, or where the answer
   goes on "Stäng".

On the conversation's page:

1. The tab says Min AI and the trail says "Startsidan › Sjukfrånvaro idag": the way back to the conversations is
   missing.
2. The question has become the title "Sjukfrånvaro idag" (written by the model). The one thing has four names along the
   way: "Fråga AI" (the button), "Min AI" (the tab), "assistenten" (the line under the title, the sender and the box)
   and "samtalet" (the row on Start). The vocabulary gives each of them a meaning (`docs/reference/vocabulary.md`: Min
   AI is the place, the assistant is who answers); the fault is that the row on Start uses a fourth word for the place.
3. The calls again; unfolded they show two reads, of which one is drawn as a card.
4. The answer's text said "(0 rader)" and the card under it said "1 sjukanmälan" when the page was opened again a
   little later the same morning: the card is read again, the text stands. Nothing says when the card was read or that
   it has changed.
5. The row in the card is named "hr:emp:1003", the source's key, where a person's name belongs.
6. "Visa allt" stands beside a card that already shows all it has.
7. The model menu offers one model. The box stands far under a nearly empty white card.

Also: the transcript's messages are announced as "Meddelande från user" and "Meddelande från assistant", in English.

From the second session's cases, what each answer hid:

- **Absence against staffing.** Four shifts exist today and one of them is on a person on sick leave; the payroll
  system's only row is for 17 December and was presented beside today's absence as if it were today's.
- **Leave.** Two applications, both flagged as a clash by their source, overlapping 29–30 December. The model saw only
  the count (`hr.leaveRequests` hands the model a summary), so the answer could not say which.
- **Budget.** Budget 37 400 000 kr, forecast 38 110 000 kr, 710 000 kr over (1.9 %), driven by substitutes, cost centre
  KS-4410. The card "Ekonomi" under Mina verktyg comes from Qlik and shows −5,1 mnkr, another measure.
- **Room 4B.** Three things in three systems (a news item, a service desk case, an incident report), drawn without
  saying which was a hit about the room and which was a whole list.
- **Invoices and calendar** are not drawn here. The calendar case is a different fault: the wrong source was chosen.

## The proposal

The card on Start holds, in reading order: the question, the answer, what it rests on, and the line to ask on.

- **Underlag.** One word in place of both the calls and the row "Visa i samtalet". Every read is one card: the list's
  name, its system and its count in the list's own noun, folded the way an older answer's card is folded in the
  conversation today (`FoldedCard`). The read the answer is about is open when the answer is written, with the names
  the answer's text may not hold; the others are folded and read when unfolded. Nothing opens or closes by itself.
  "Öppna hela listan" leads to the list's own page (D126 rule 11). One line under the reads says where they come from,
  in the words the application has ("Inget av det sparas på Startsidan").
- **The follow-up line.** While an answer stands, the page's one field is "Ställ en följdfråga" with "Skicka", at the
  foot of the card, and the card stands where the line stood. "Ny fråga" starts over. On a follow-up the exchange
  before is folded over the question, opened by the person only.
- **Kept as today:** "Öppna i Min AI" as the one way to the conversation's page, "Stäng", and the time and model under
  the answer.

The cases (boards 4 to 7):

- **Staffing:** the day's shifts first, the payroll system's row apart and saying which day it is for. The board draws
  a column of absence beside each shift. That column joins two systems and may only be made on the person's key, never
  on a name; `hr.whoIsOn` has no declared view today and the shifts' person references are not known to be the same
  key. Without a safe join the two lists are drawn one under the other.
- **Leave:** the answer says that the model was given the count only and points at the list; the list, read by the
  browser as the person, shows names, periods and the source's clash flag. The model's access is not widened.
- **Budget:** three key figures (`KeyFigure`), with the cost centre and period in the card's heading. The heading's
  system name is all that tells it from the Qlik card further down the page.
- **Room 4B:** one card per source with the status row Att göra uses; "1 träff av 6" tells a hit from a whole list;
  three states can be told apart: read with hits, read with nothing about the room, and could not be read.

On the conversation's page (board 8): the trail passes Min AI, the sender is "Assistenten", the same Underlag part is
drawn, a read that differs from when the answer was written says so on a line directly under the answer with both
times (the card is not opened for it), a row shows the person's name (read by the browser as the person, as
`TurnCardRow` does), and the model menu is drawn only where there is more than one model.

A first version of the boards was read by an independent reviewer before the canvas was shown. What it found and what
was changed: invented data that contradicted itself; "Min AI" used for both the place and the one who answers; a line
"Sparat som samtalet …" that replaced the model's name against the product owner's choice; two offers to continue; a
fold that differed from the application's; a table stretched over the whole card. A lighter variant, where every read
was only a row linking to its list, was dropped when the second session asked for the material to be shown in the
answer.

## What the proposal would change, if chosen

- D141 rule 10's sentence about the row under an answer on Start, and D138 item 9 (what the card holds and where the
  line stands), by dated notes; the pane beside a page keeps its row, since a table has no room there, but its words
  should follow the button's ("Min AI").
- A turn would record every read, not one view, so that each can be drawn (`MessageMeta.reads` carries the capability
  today; whether it carries the input needed to read it again was not checked), with its state: read, empty, failed.
- The mark "Ändrat sedan svaret" needs the count the turn recorded (`MessageMeta.viewRows.count` exists for the one
  view).
- The staffing column needs a declared view for `hr.whoIsOn` and a join on a shared person key. That is a connector
  and protocol question, and the general machinery's, never one domain's.

## Open, for the product owner

1. "Stäng" and "Ny fråga" do nearly the same thing: both leave the conversation, and "Ny fråga" also puts the cursor in
   an empty field. Should both exist?
2. The model's name on Start: kept in the proposal. Does it help there?
3. The staffing column: build the join, or draw two lists?
4. A long answer pushes the follow-up line under the edge of the screen (board 7). Should it stay in reach while the
   page scrolls, as a page's foot does (`page-frame.tsx`, D130)?
5. Budget: is the source's name enough to tell the finance system's figure from Qlik's, or should the answer say that
   they are different measures?

## Not drawn, not examined

Invoices and the calendar case; cited sources and the week of a proposal, which today use the same row "Visa i
samtalet" and need the same treatment; the pane beside a page; an answer on its way; dark mode; 320 px (the phone board
is 390 px). Keyboard order and screen-reader output of the proposal (the boards are pictures of real components, never
run through `tests/a11y`); answers with a filled-in action, a tool start or work items; other systems' assistants.
The static copies on the canvas were compared with the renderer's captures: three are identical and four differ only in
the anti-aliasing of one line of text.
