# The communication guide, page by page, against the sketch · 2026-12-01

Asked by the product owner on 2026-12-01: check the reference site's own ways in against the sketch. Could each be
built with it, and which parts does each need (a checklist, a text block and so on)? The sketch is the canvas of
[the review of audience entrances and their apps](2026-12-01-audience-entrances-and-their-apps.md): an entrance of
items, guidance pages written from a closed catalogue of ten kinds of block (board 17), and apps as packages of parts.

Method: the thirty addresses the site's own page map lists (`https://kommunikation.sundsvall.dev/sidkarta`, with the
start page and the page about the guide) were fetched on 2026-12-01 as the server sends them. The components on each
page were counted by the site's own class names and by its controls, and one sample of each component was read to
name it. Every page had also been read in a browser the same day for the first review.

Not verified: a count by class name says that a component is on a page, not how it behaves; behaviour is from the
earlier reading. Two pages (`/ai-inom-kommunikation`, `/kvalitetskriterier`) use class names of their own and were
read by their headings and controls instead. Nothing was built, and whether Astryx's Markdown draws a table was not
looked up.

## 1. In short

Every page can be built with the sketch's model. The catalogue of blocks as drawn cannot build them: it was read off
the site's interactive parts and misses its three most common plain ones.

- **Thirty addresses become one entrance, twenty-five guidance pages, three apps and two that are not needed.**
- **Three kinds of block are missing and most pages use them**: a notice (21 pages), a group of cards (20) and two
  columns of do and avoid (16).
- **Three kinds as drawn are too narrow**: a checklist needs groups with headings (all 13 of its pages), the
  situation chooser is also drawn as tabs (4 pages), and the test has two relatives with an outcome in place of right
  answers (2 pages).
- **The rest of what the pages hold is text**: numbered principles, quotations from a law, tables and sequences of
  steps can be written in a text block, at the cost of their form.
- **No guidance page has a picture in its markup**: the images are icons. A picture block is not needed for this
  entrance, though another entrance may need one.

## 2. What each address is

| Address | In the sketch |
|---|---|
| `/` | The entrance, with its two views (boards 10 and 11) |
| Twenty-four pages (section 4) | Guidance pages, written in Clew from blocks |
| `/ai-inom-kommunikation/illustrationer` | A guidance page that holds an app (a picture from a description) and a text to copy |
| `/informationsutskick` | An app (boards 1 to 5) |
| `/tryckmaterial` | An app of the same kind, with a format, a colour, a picture the person crops, a QR code and a print profile |
| `/sidkarta` | Not needed: the entrance lists what it holds |
| `/verktygskatalog` | Not a page: the list of apps, which Clew keeps in Administration and the assistant knows by description |

## 3. The site's components, and the kind each needs

Pages are counted out of the twenty-five that hold guidance.

| Component on the site | Pages | Kind in the sketch | Verdict |
|---|---|---|---|
| Numbered parts with text, lists and sub-headings | 25 | Text | Holds |
| A notice: a tip, a reminder, a warning (13 pages have a warning) | 21 | None | **Add: a notice**, with a tone. Astryx's banner |
| A group of cards, each a title, a text and often a short list | 20 | None; "App eller verktyg" is one card that leads somewhere | **Add: cards.** One kind for a card with or without a destination, which takes in the app card, the course card (3 pages) and the tool card |
| Numbered statements, some with an example | 19 | Text | Holds as a numbered list; the large numerals are lost |
| Do and avoid, two titled lists | 16 | None; "Före och efter" is the nearest | **Widen to a comparison**: two titled columns, for do and avoid, allowed and not, and before and after |
| A checklist with a counter and a reset | 13 | Checklist | **Widen**: all thirteen are built of groups under headings |
| A situation chooser: pick one, read what holds | 13 | Situation chooser | Holds. Eleven by class name, two read by their controls |
| A contact person | 8 | Contact person | Holds; one page lists the person for every administration, which needs the role in the directory |
| A text to copy | 4 | Text to copy | Holds |
| Before and after, with what is wrong and what was done | 5 | Before and after | Holds, inside the comparison |
| A figure with a sentence | 5 | None | Optional: a figure. Text otherwise |
| Tabs or a filter over the page's own content | 4 | None | **Widen the situation chooser**: the same thing drawn as tabs |
| A quotation from a law or a routine, with its source | 4 | Text | Holds as a quotation |
| A sequence: a chain of roles, a stair of levels | 6 | Text | Optional: steps. A numbered list otherwise |
| Files to take | 3 | Files | Holds; 34 files in all, so the file store comes first |
| A test with answers, explanations and a result | 3 | Test | Holds |
| A decision path of yes, no and do not know; a level guide by score | 2 | None | **Widen the test**: questions with fixed answers and an outcome by rule or by sum |
| A table | 2 | Text | Holds if the Markdown component draws tables; not looked up |
| Questions that fold out | 1 | None | Optional: sub-headings in a text block otherwise |
| A file-name builder: four fields that become a text to copy | 1 | An app | An app that takes in fields and gives text, with no function under it |
| Colour samples of the graphic profile | 1 | None | Text with the colours' names and values; a sample has no kind |

The catalogue after this, eleven kinds where ten were drawn: text, notice, cards, comparison, checklist, chooser,
questions with an outcome, text to copy, files, contact person, assistant. Optional beside them: a figure, steps,
questions that fold out.

## 4. Page by page

"As drawn" is what the ten kinds of board 17 give. "Also needs" is what this review adds; where it names only kinds
marked optional above, the page can be written with text in their place.

| Page | As drawn | Also needs |
|---|---|---|
| `/ai-inom-kommunikation` | Text, chooser (8 tasks), text to copy | Cards |
| `/ai-inom-kommunikation/illustrationer` | Text, text to copy (2), app card | Notice, cards, comparison; colour samples as text |
| `/chef-intern-kommunikation` | Text, checklist (9), chooser (14), contact | Notice, cards, comparison, chooser as tabs; optional figure and steps |
| `/dialogguiden` | Text, checklist (25), chooser (7) | Notice, cards, comparison, **questions with an outcome**; optional steps |
| `/digitalakanaler` | Text, checklist (16), chooser (7), before and after | Notice, cards, comparison, chooser as tabs; optional figure |
| `/dokumenthantering` | Text, chooser (10) | Notice, cards, comparison; a table; the file-name builder as an app |
| `/evenemang` | Text, checklist (11), chooser (3), before and after, app card | Notice, cards |
| `/intern-kommunikation` | Text, checklist (11), chooser (9), contact | Notice, cards, comparison; optional figure and steps |
| `/klarsprak` | Text, checklist (15), before and after, contact, assistant | Notice, cards, comparison |
| `/kommunikationsstod` | Text, contact (six administrations) | Notice, cards; optional figure and steps |
| `/kvalitetskriterier` | Text | **Questions with an outcome** (4 questions, 12 answers) |
| `/mallar` | Text, files (27), contact, app cards | Notice, cards, comparison |
| `/mediekontakter` | Text, chooser (8), before and after, test, contact | Notice, cards, comparison |
| `/motesrutiner` | Text, checklist (10) | Cards, comparison |
| `/om-guiden` | Text | Notice, cards |
| `/planera-kommunikation` | Text, checklist (6), text to copy, files (1), assistant, app card | Notice, cards |
| `/planeringsrutiner` | Text, chooser (5 steps of a process) | Notice, cards, comparison |
| `/prioriteringskriterier` | Text, checklist (9), text to copy | A table; optional steps |
| `/publicera-personuppgifter` | Text, checklists (21), chooser (11), test (8) | Notice, cards, comparison |
| `/riktlinjeutbildning` | Text, test (8) | Notice |
| `/skyltar` | Text, chooser (5), contact | Notice, cards |
| `/styrdokument` | Text, chooser (7) | Notice, cards, comparison; optional steps |
| `/svarnadda-malgrupper` | Text, checklist (10) | Notice, cards, comparison, chooser as tabs (3); optional figure |
| `/tillgangliga-dokument` | Text, checklist (16), files (6), contact | Notice, cards, comparison; optional questions that fold out |
| `/utskick` | Text, checklist (14), chooser (6), before and after, app card | Notice, comparison, chooser as tabs |

With the notice, the cards and the comparison added, fourteen pages are written entirely from blocks. Nine more are
too once a figure, steps or a table is written as text. Two, `/dialogguiden` and `/kvalitetskriterier`, wait for
questions with an outcome.

## 5. What is not a block

- **The page's own menu of its parts.** Every guidance page numbers its parts ("Del 3 · Välj digital kanal") and
  has a strip of their short names ("Vem du når", "Tidplan", "Kanaler") that stays at the top while the page scrolls.
  The strip stands outside the page's main content, which is why the count by class name in section 3 does not list
  it; it was read in a browser on 2026-12-02. In the sketch it belongs to the page frame: every second-level heading
  starts a part, and the menu is Astryx's `Outline`, in a panel before the column, with the part in view marked
  (board 12, drawn on 2026-12-02). On a phone it is a button under the title that opens the list (board 29). The
  labels are the parts' short names, since the headings themselves were cut off in the panel. Asked whether the
  editor writes the short name or the heading is used as it is, the product owner answered on 2026-12-02 that the
  editor writes it. Board 17 shows where: a page is divided into parts by "Ny del", which holds the part's heading
  and its short name of at most 24 characters, so a heading of the second level is made in one way only and no
  longer stands in a text block. One thing is open: on a phone the menu does not stay in view, and letting it
  stick would be a new job for the page frame's sticking row, which
  [D130](../decisions/D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md) keeps as one of two
  hand-written placements.
- **The assistant on the page**, with three or four starter questions on each. In the sketch it is the page's own
  "Fråga AI"; whether an editor writes starter questions is question 7 of the first review.
- **Reviewers.** The sign-in by access code and the comments per page are a review step for the content, not content.
  Not designed.
- **The two views.** They belong to the entrance, not to a page: every page is reachable in both.

## 6. The apps

| On the site | In the sketch | Lacks |
|---|---|---|
| The mailing | Drawn (boards 1 to 5) | A repeated group and a picture as fields; a designed page as PDF |
| Print material | The same kind of app | Those, and a picture the person crops, a QR code and a print profile |
| An illustration from a description | An app that takes in a text and gives a picture | A fifth result beside the four of the first review's section 12: a picture |
| "Översätt till klarspråk" | Instructions alone, giving text to copy | Nothing new |
| The communication plan | A form and a Word template | Nothing new |
| The file-name builder | Fields that become a text to copy | An app with no function under it: a text template is enough |

## 7. What it changes in the sketch

- Board 17's catalogue was redrawn with the eleven kinds on 2026-12-02, at the product owner's word, and board 12 as
  a typical page of the guide ("Kommunicera evenemang") holding eight of them: text, cards, a notice in two tones, a
  chooser, a comparison, a checklist in groups, a card that leads to an app and the contact person.
- The first review's section 5 says ten kinds, and its section 2 counts the situation chooser on ten pages; by the
  site's markup it is on thirteen. Its count of the checklist, thirteen pages, holds.
- The order of work does not change: the entrance of items first, then a first app, then pages and blocks. Within
  pages and blocks the first kinds are text, notice, cards, comparison and checklist, which together write most of
  every page.
