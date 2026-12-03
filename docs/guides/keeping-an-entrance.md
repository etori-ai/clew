# Keeping an audience entrance

For the people who keep an audience entrance ("ingång"): the editor in a department who places what the department's readers need and writes their guidance pages, and the administrator who makes the entrance and chooses its editors. It follows the pages in the order you meet them and uses the product's own words for every button and heading. How an entrance is built is explained in [Audience entrances](../architecture/entrances.md); what works in this checkout, with its limits, is in [implementation status](../reference/status/entrances.md).

An entrance is a page per profession or task, such as managers or communicators, that gathers what that group needs from every connected system, with guidance written for it ([D165](../decisions/D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md)). Its readers reach it from the menu "Verktyg", under the heading "Ingångar". It is not an intranet: there is no news, no feed and no page outside an entrance, and you choose what goes under which heading, never a layout.

## Who does what

| Who | What they do | How they get there |
|---|---|---|
| The administrator | Makes an entrance, chooses its editors, may keep publishing to themselves, takes an entrance in from a file, removes one | Holds the capability "Administrera ingångar" (`admin.entrances`), given as every capability is ([D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)): a provisioned group with the external id `capability:admin.entrances`, or a group mapped to it on Administration › Användare |
| An editor | Changes the entrance's draft, places things, writes its guidance pages, publishes it unless an administrator keeps publishing, exports it | Is in the entrance's editors: a role, a unit or a group the administrator chose. An editor needs no capability; one who holds none finds Administration with the one section Ingångar |
| A reader | Reads the published entrance | Is in the entrance's readers ("Vem får läsa ingången") |

Everything below is on Administration › Ingångar (`/admin/entrances`), which lists the entrances you keep, every one for the administrator, with its views, what it holds ("2 sidor, 5 verktyg, 3 siffror, 1 länk"), its editors and its state.

## Make an entrance

The administrator presses "Ny ingång" and fills in:

- **"Namn"**: the entrance's heading, for example Kommunikation.
- **"Adress"**: offered from the name. The page is reached at `/entrances/<adress>`, and the address cannot be changed once the entrance is made.
- **"Från en exporterad fil"**: leave it empty for a new entrance. It is for taking one in; see [Export an entrance, and take one in](#export-an-entrance-and-take-one-in-from-another-installation).

"Skapa ingången" makes the entrance as a draft with no views. Nobody reads it until it is published.

Then, on its tab Inställningar, under **"Redaktörer"**, "Lägg till" chooses who keeps it among "Roller", "Enheter" and "Grupper". A unit takes in everyone who belongs to it or leads it ([D160](../decisions/D160-an-audience-that-names-a-unit-reaches-everyone-who-belongs-to-it-or-leads-it.md)). Editors are always chosen: an entrance cannot be kept by everyone. With nobody chosen, only the administrator changes it. Each editor's row has its own "Ta bort".

The switch **"Bara en administratör publicerar"** keeps publishing to whoever holds "Administrera ingångar": the editors still change the draft, and the entrance's head tells them "Den här ingången publiceras av en administratör."

"Ta bort" in the entrance's head removes it, both the draft and what is published, after asking. Its address then answers as an address nobody made.

## Who reads it, and its views

On **Inställningar**, the card "Ingången" holds:

- **"Namn"** and **"Beskrivning"**, the line under the name.
- **"Adress"**, shown and fixed.
- **"Vem får läsa ingången"**: "Alla som är inloggade", or "Endast valda" by role, unit and group. Someone who is not among them does not see that the entrance exists, not even with its address.

"Spara" saves the card; "Ångra ändringar" lets go of what you wrote.

The card **"Vyer"** holds the entrance's views. A view is what one group sees when it opens the entrance: managers might get "Chef" and someone new in the role "Ny som chef". "Ny vy" asks for the view's **"Namn"**, which you and the assistant beside the page know it by, and **"Visas först för"**. An entrance has at most six views, and needs at least one before it can be published.

Which view a reader sees is decided in this order: the first view in the list whose "Visas först för" names the reader's role, unit or group, wherever a view for everyone stands; otherwise the first view for everyone; otherwise the first view. The page has no choice of views of its own. A reader with more than one assignment chooses one of them under "Visa som" in the menu under their name, and sees the view that the rule gives for that unit and the role they have there, with their groups ([D167](../decisions/D167-the-design-proposal-is-the-reference-for-clews-look-and-layout.md) item 6). A view whose "Visas först för" names nobody a reader is, as any of their assignments, is not shown to them: give every view an audience that someone it is meant for is in. Move a view by its handle; removing one that holds sections asks first, since what is in it goes with it.

## Sections and what goes in them

On **Innehåll**, "Vy" chooses the view you work on, and "Nytt avsnitt" adds a section: a **"Rubrik"** and a **"Rad under rubriken"**. On a section's heading line are its buttons: "Lägg till", "Flytta upp", "Flytta ned", "Ändra rubriken" and "Ta bort".

"Lägg till" offers:

- **"Ny sida"**: a new guidance page of the entrance's own, with its card in this section. See [Write a guidance page](#write-a-guidance-page).
- **"Sida i ingången"**: a card to a page the entrance already has. Choose the page; one the section already leads to is shown and not offered again, and the same page may stand in other sections and views. With no page, or a card to every page already in the section, the choice says why it cannot be made.
- **"Något som redan finns"**: a view, a figure, an assistant or an action of a connected system. See [Place things from connected systems](#place-things-from-connected-systems).
- **"Länk"**: an address outside Clew, with its **"Namn"**, its **"Adress"** (beginning with `http://` or `https://`) and a **"Rad under namnet"**. A link opens in a new tab and says so.

Each card in a section says what it is and where it is from ("Verktyg · HR-systemet"), its name and the line under it. A card's name is its system's own and cannot be changed; the line under it is yours. Press the name to write the line ("Rad under namnet"); it starts with what the system says about the thing. In the same dialog, every card but a figure has **"Ägare"**, who answers for the service ("HR-avdelningen"), and **"Tillstånd"**: "Inget", "Ny" or "Kommer snart". The reader's card says them under a line, "Ägs av HR-avdelningen" and the word of the state. A card that is coming is shown with its name and line but leads nowhere, so a reader cannot open it yet; choose "Inget" or "Ny" when it is ready. Neither changes who sees the card: only those who may use the thing ever see it. The row on Innehåll shows the state and the owner too. A guidance page's card is named by the page's title, which leads to the page's editor, and its line is behind its pencil. Move a card by its handle, with the keyboard or by dragging, and remove it with its own button.

A section holds at most 40 cards, a view at most 20 sections and four figures, and the entrance at most 200 cards in all.

## Place things from connected systems

"Något som redan finns" opens **"Lägg till från anslutna system"**, a page of its own: everything the connected systems offer that you yourself may use, and nothing else. Search it with "Sök", and narrow it by "Från" (the system) and "Sort":

| "Sort" | What it is | The reader gets |
|---|---|---|
| Verktyg | A view that opens without anything to fill in, or an action that stands by itself | The view on its own page, with the entrance as the way back; or the action's dialog, whose last button makes the work item |
| Siffra | A key figure of an area | A tile with its value, at most four in a view |
| Assistent | Another system's assistant | A new conversation with that assistant |

"Lägg till" places the thing in the section you came from; what is already there says "Tillagd". The same thing may stand in another section or view too. "Klar" leads back.

The column **"Erbjuds ingångens läsare"** says how many of the entrance's readers Clew would offer the thing to:

| It says | It means |
|---|---|
| "312 av 340" | Of the 340 people who may read the entrance, Clew would offer it to 312 |
| "Alla 212" | All 212 who may read the entrance |
| "Avgörs i" and the system's name | An assistant: only its own system can say who may use it |
| "För få läsare för att räknas" | Fewer than five people may read the entrance, too few to count without telling what one person may use |

It is a count and names nobody. It says who Clew would offer the thing to, not who has access in the system itself, which answers only when asked as each person. Placing a thing gives nobody access to it: a reader who may not use it never sees its card.

## Two marks on a card

On Innehåll, and on a card on a guidance page, a card may carry one of two marks:

- **"Visas inte för dig"**: the thing does not show for you. It may be switched off or removed in its system, or something you may not use yourself. Whoever may use it still sees it, and whoever may not never sees the card. Another editor may have placed it; you cannot place it again yourself.
- **"Erbjuds ingen läsare"**: nobody who may read the entrance may use it now, so the card shows for none of them. Said only when five or more people may read the entrance.

When a system's administrator is about to take in a changed declaration that would make cards stop showing, Administration › Anslutna system warns them, card by card ("2 kort i ingångar slutar visas"). Nothing repairs a card: the editor replaces or removes it.

## Write a guidance page

"Lägg till" › "Ny sida" in a section asks for the page's **"Rubrik"**, its **"Adress"** (offered from the title; the page is reached at `/entrances/<ingång>/<sida>`) and the **"Rad under namnet"** on its card. "Skapa sidan" saves the page and its card together and opens the page's editor. Under the view's sections, the card **"Sidor"** lists every page of the entrance, with its address and where cards lead to it, a page no view places among them; "Sida i ingången" places such a page in a section. Removing a page asks first and says which cards go with it.

The page's editor (`/admin/entrances/<ingång>/pages/<sida>`) has the page's head (the way back to the entrance, the title, the entrance's state, "Förhandsvisa"), the canvas, and beside it the panel:

- **"Dator", "Platta", "Telefon"** draw the canvas at the width a reader gets.
- The tab **Block** holds "Lägg till", the kinds of block you may add, each with a line that says what it is for, and "Sidans block", every entry of the page in order with buttons to move it up, move it down and remove it. "Sidans rubrik och adress" comes first and opens the page's own fields.
- The tab **Egenskaper** holds the fields of the entry you selected, on the canvas or in the list.

A new entry goes after the one selected, filled with words for you to write over ("Skriv texten här."). The canvas shows the page as its reader will meet it. On a phone the panel is a dialog, opened by "Redigera sidan".

**Saving.** Every change is saved into the entrance's draft as you make it: an entry added, moved or removed, and a choice (a tone, a layout, a right answer, a role), at once; a field when you leave it, or on Enter in a one-line field; "Spara" saves what the selected entry's fields hold. Until a change is saved the canvas marks it "Det som står här är inte sparat ännu." Nothing is undone, so remove with care: a removal asks first ("Ta bort notisen?").

**Parts.** "Ny del" divides the page: a **"Rubrik"** and a **"Kort namn"**, at most 24 characters, which is the part's name in the page's own menu, "På den här sidan". Everything after a part until the next is that part's.

**The page's address** may be changed in its own fields. The old address of a published page stops working when the entrance is published again.

## The kinds of block

| In "Lägg till" | What it is for | What you fill in | What the reader gets |
|---|---|---|---|
| "Text" | Stycken, listor, mellanrubriker och citat | The text, in [Markdown](#what-a-text-may-hold) | The text |
| "Notis" | Viktigt att veta, ett tips eller en varning | "Ton" ("Viktigt att veta", "Tips", "Varning"), "Rubrik", "Text" | A banner that says its tone in words |
| "Kort" | En grupp kort, med eller utan länk vidare | "Hur korten visas" ("Sida vid sida", "Steg i ordning", "Utfällbara"); "Lägg till kort": "Skrivet kort" ("Rubrik", "Siffra", "Text"), "Sida i ingången", "Länk", or "Något som redan finns" (a view or an action); a card that leads somewhere has its "Rad under namnet", "Ägare" and "Tillstånd", as on Innehåll | Cards side by side, numbered steps or fold-outs; a card that leads somewhere opens it |
| "Jämförelse" | Gör så och undvik, eller före och efter | Two columns, each "Rubrik", "Markering" ("Ingen", "Bra", "Inte bra") and "Text" | Two cards side by side, the mark named in words |
| "Checklista" | Punkter i grupper, med räknare | "Grupper", each with a "Rubrik" and its points ("Punkt", "Rad under punkten") | Boxes to tick, a count and "Nollställ". The ticks stay in the reader's own browser and are seen by nobody else |
| "Väljare" | Välj en situation, som lista eller flikar | "Vad läsaren väljer", "Visas som" ("En lista att välja i", "Flikar"), and each "Val": "Namn", "Rubrik över det som gäller", "Det som gäller" | The choices, and what holds for the one chosen |
| "Frågor med utfall" | Ett test, eller en bedömning med resultat | "Hur svaren räknas" ("Rätt svar, ett test" or "Poäng, en bedömning"); the questions, each answer right or wrong, or with its "Poäng" and perhaps an "Utfall" of its own, and a "Förklaring"; the outcomes, each for a range of right answers or of points | All the questions, "Visa resultat" and "Börja om". The result is worked out in the reader's browser and sent nowhere |
| "Text att kopiera" | En mening eller en prompt | "Vad texten är", "Text att kopiera" (plain text, copied as it stands) | The text with "Kopiera" |
| "Kontaktperson" | Rätt person ur katalogen för läsaren | "Roll" ("Läsarens chef", or a position the directory provides), "Vad personen är för läsaren" | The person who holds the role nearest the reader, with how to reach them |

**Questions with an outcome** must give every reader an answer, and the editor checks it as you write: every outcome must be reachable, no two outcomes may share a result, and with points every sum the answers can give must fall in an outcome's range, unless an answer leads to an outcome of its own. Beside the outcomes the editor shows the sums no outcome holds, two outcomes that share a result and an outcome nothing reaches. In a test, each question has exactly one right answer.

**A contact person is a role, never a named person.** "Läsarens chef" is whoever leads the reader's own unit, or else the nearest unit above it that someone else leads. A position is whoever holds it nearest the reader in the organisation. Each reader sees their own; the reader is never their own contact, and where nobody holds the role for a reader, the block is not shown to them. Positions are offered only when the directory provides them. Nothing about the person is kept in the entrance.

Two kinds of block are in the format and not offered yet: **"Filer"**, since where a file or a picture is kept is not settled, and **"Assistent"**, since whether a page's text may be given to an assistant is not settled.

## What a text may hold

Every field that takes Markdown says the rule under it:

> Skrivs i Markdown. Länkar får gå till https://, http://, mailto: eller en sida i Clew. Inga bilder, ingen HTML, inga listor med rutor att kryssa i (de görs med en checklista) och inga rubriker på nivå 1 och 2 (de görs med en ny del).

So a text may hold paragraphs, **bold** and *italic*, ~~strikethrough~~, lists and numbered lists, quotations, tables, code, and headings from the third level (`### Rubrik`). A link may go to an address beginning with `https://`, `http://` or `mailto:`, to a page in Clew (a path such as `/people`, not under `/api/`), or to a part of the same page, written `#` and the part's id; the editor does not show a part's id, which is in the exported file. An address written bare, or in angle brackets, becomes a link. A link to the web opens in a new tab.

A text block holds at most 12 000 characters, and the text of a notice, a card, a column, a choice, an explanation or an outcome at most 4 000. The server also bounds what a text may cost to read: at most 200 of each of `[` and `]`, 400 runs of `*`, `_` and `~`, 20 lines of nothing but `=` or `-`, and 32 levels of quotations, lists and emphasis inside each other. A text is checked by the server when it is saved, and a refusal is said on the field it came from, in the server's words, while the block on the canvas says "Inte sparat". What you wrote stays in the field until it is saved. The whole rule is in the [reference](../reference/entrances.md#what-a-text-may-hold).

## Preview and publish

"Förhandsvisa" in the page editor's head draws the page whole, as its reader will meet it, with the page's own menu. A card to a view leads to the view with the editor as its way back; a card to another page of the entrance leads to that page's editor, since a draft page has no reader's page yet; and an action's card says that no action is started from a preview. "Förhandsvisa" again goes back to editing.

Readers are only ever given what was last published. Until the entrance is first published, it is listed for nobody, and its address shows "Ingången finns inte", as an address nobody made does. "Publicera" in the entrance's head (on its Innehåll and Inställningar, not in the page editor) publishes the whole draft, its guidance pages with it, and says the entrance's name with "är publicerad. Läsarna ser nu ingången så som den ser ut här." From then on the entrance is listed under "Ingångar" in the search of the header's field and as a card in "Mina verktyg" on Start for everyone who may read it, opens at the view meant for them, and shows each reader only the cards they may use. "Visa ingången" opens it as a reader does.

What you change after that stays in the draft until you publish again; the state says "Ändringar är inte publicerade". The states are "Utkast" (never published), "Publicerad" and "Ändringar är inte publicerade".

## When someone else saved first

Two editors may work on one entrance. Every change is made against the draft as you last read it, so when someone else has saved since, Clew refuses yours, and the page stops: a warning says "Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen." with "Läs in igen", and every field and button says why it waits ("Någon annan har ändrat ingången. Läs in den igen innan du ändrar något."). Nothing of yours is sent over their change. "Läs in igen" reads the entrance as it is now and lets go of what you had not saved; then make your change again.

A change Clew refuses for its content is said where you made it, in the server's words, and what you wrote stays in the field.

## Export an entrance, and take one in from another installation

"Exportera" in the entrance's head downloads its draft as a file, `<adress>.entrance.json`: its views, sections, cards, guidance pages and readers. Its editors are not in it. It is also how one municipality hands an entrance to another.

To take one in, the administrator presses "Ny ingång" and chooses the file under **"Från en exporterad fil"** (at most 3 MB). The name and the address are offered from the file, and "Skapa ingången" makes a new entrance as a draft, kept by nobody but the administrator until its editors are chosen. Clew holds the file to every rule a draft is held to and says what it refuses in the dialog. What the file points at that this installation does not have is kept and marked "Visas inte för dig" until an editor replaces it or removes it. The readers and the views' "Visas först för" name units and groups by the other installation's ids, which name nothing here: choose them anew before publishing.

The file's format is published as JSON Schema; see the [reference](../reference/entrances.md#the-document).

## What is not built

- Files and pictures on a page, and an assistant on a page, wait for their questions.
- An entrance has no assistant of its own, and there is no choice of where an entrance shows: it is always under "Ingångar" in the header's search and a card of "Mina verktyg" on Start, never a block of its own there.
- Tools of Eneo's are not placed yet ([D164](../decisions/D164-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md), step 3).
- The assistant does not change an entrance or a page. "Fråga AI" on an entrance is told the entrance, the view open and the cards on it the reader may use, by their names, never the lines you wrote under them; on a guidance page it is told the page's title and not its text.
- Search does not find an entrance or a guidance page.
- Nothing is undone, and there is no history beyond the audit trail.
- No manual pass with a screen reader has been made of any of it.
