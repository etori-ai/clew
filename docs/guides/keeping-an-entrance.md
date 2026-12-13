# Keeping an audience entrance

For the people who keep an audience entrance ("ingång"): the editor in a department who places what the department's readers need and writes their guidance pages, and the administrator who makes the entrance and chooses its editors. It follows the pages in the order you meet them and uses the product's own words for every button and heading. A short section at the end is for a reader. How an entrance is built is explained in [Audience entrances](../architecture/entrances.md); what works in this checkout, with its limits, is in [implementation status](../reference/status/entrances.md).

An entrance is a page per profession or task, such as managers or communicators, that gathers what that group needs from every connected system, with guidance written for it ([D165](../decisions/D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md)). Its readers reach it from the menu "Verktyg", under the heading "Ingångar". It is not an intranet: there is no news, no feed and no page outside an entrance, and you choose what goes under which heading, never a layout. You edit it where it is read: in a workspace that shows the entrance as its reader meets it ([D169](../decisions/D169-an-entrance-is-edited-where-it-is-read-in-the-workspace-its-guidance-pages-have.md)).

## Who does what

| Who | What they do | How they get there |
|---|---|---|
| The administrator | Makes an entrance, chooses its editors, may keep publishing to themselves, takes an entrance in from a file, removes one, and does everything an editor does | Holds the capability "Administrera ingångar" (`admin.entrances`), given as every capability is ([D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)): a provisioned group with the external id `capability:admin.entrances`, or a group mapped to it on Administration › Användare |
| An editor | Changes the entrance's draft in its workspace, places things, writes its guidance pages, publishes it unless an administrator keeps publishing, exports it | Is in the entrance's editors: a role, a unit or a group the administrator chose. An editor needs no capability; one who holds none finds Administration with the one section Ingångar |
| A reader | Reads the published entrance, and stars the things of it they want on their Start | Is in the entrance's readers ("Vem får läsa ingången"). Whoever keeps an entrance may read its published page too, but the menu lists it only for its readers. Everyone signed in sees its name and line on the overview "Ingångar" |

An editor reaches an entrance from its own page: "Redigera", beside "Visa som", is shown to whoever keeps the entrance and to nobody else. You may read the published page of an entrance you keep even when you are not among its readers; the menu "Verktyg" › "Ingångar" then does not list it for you, so you reach it from here, from the overview "Ingångar" (see [For a reader](#for-a-reader-the-overview-the-star-and-mina-verktyg)), where its card says "Du håller den här ingången.", or by its address. Every entrance you keep is also on **Administration › Ingångar** (`/admin/entrances`), every one for the administrator. Its list says "3 ingångar, 2 publicerade" and has a row per entrance:

| Column | What it says |
|---|---|
| "Ingång" | The entrance's name, which opens its workspace, and what it holds under it ("2 vyer, 24 sidor, 4 verktyg") |
| "Läsare" | Who reads it: "Alla som är inloggade", or the roles, units and groups by name |
| "Redaktörer" | Who keeps it, by name, or "Bara administratörer" |
| "Läge" | "Utkast", "Publicerad" or "Ändringar är inte publicerade" |
| "Ändrad" | When the draft last changed |

At the end of each row, **"Hantera"** holds "Ändra redaktörer för …", "Exportera" and "Ta bort". An editor who is no administrator finds "Exportera" alone there, and no "Ny ingång". On a phone each row says what the entrance holds, its readers, its state and its editors, with "Hantera" at its end.

## Make an entrance

The administrator presses **"Ny ingång"** over the list. The page "Ny ingång" says "Ingången skapas som ett utkast. Ingen läser den förrän den är publicerad." and asks in three parts:

1. **"Vad den heter"**: "Namn", the entrance's heading, for example Kommunikation; and "Adress", offered from the name until you write one of your own. The page is reached at `/entrances/<adress>`, and the address cannot be changed once the entrance is made. It is small letters a–z, digits and hyphens; `new` is Clew's own ("Den adressen används av Clew. Välj en annan adress för ingången.").
2. **"Vem den är för"**: "Alla som är inloggade" ("Alla kan öppna ingången när den är publicerad."), or "Endast valda" ("Välj roller, enheter eller grupper. Andra ser ingångens namn under Ingångar men kan inte öppna den.") with "Roller", "Enheter" and "Grupper". A unit takes in everyone who belongs to it or leads it ([D160](../decisions/D160-an-audience-that-names-a-unit-reaches-everyone-who-belongs-to-it-or-leads-it.md)).
3. **"Vem som håller den"**: "Redaktörer", the roles, units and groups that fill the entrance, write its pages and publish it. Editors are always chosen: an entrance cannot be kept by everyone. With nobody chosen it says "Ingen är vald. Då ändrar bara den som har behörigheten Administrera ingångar ingången." You can choose them later.

**"Från en exporterad fil"** is optional, for taking an entrance in; see [Export an entrance, and take one in](#export-an-entrance-and-take-one-in-from-another-installation).

"Skapa och börja redigera" makes the entrance as a draft with one view, named as the entrance and opened first for everyone, and opens its workspace. Back from there is the list. "Avbryt" leads back to Ingångar and makes nothing. What is wrong is said at its field, which takes the focus.

**Change who keeps it.** "Hantera" › "Ändra redaktörer för …" opens "Redaktörer för …", with the editors' fields and the switch **"Bara en administratör publicerar"**: the editors still change the draft, and the person who holds "Administrera ingångar" publishes it; the workspace then tells the editors "Den här ingången publiceras av en administratör." "Spara" saves both, and "Avbryt" or Esc saves nothing.

**Remove it.** "Hantera" › "Ta bort" asks first ("Ta bort Kommunikation"), then removes the entrance, both the draft and what is published. Its address answers as an address nobody made, and every reader's star on it goes with it.

## The workspace

The workspace, at `/admin/entrances/<adress>`, is the same kind of workspace a guidance page is written in: the entrance on a canvas, and beside it a panel. The whole page scrolls, and the panel stays in the window beside the canvas while it does, so the fields of a card far down are in reach; where it holds more than the window, it scrolls in itself.

The head holds the way back, **"Till ingången"** (or "Ingångar" while the entrance has never been published), the entrance's name and state, a line ("Du redigerar ingången. Läsarna ser det som publicerades 2 dec. 2026.", or that it is not published yet), and at the end of the title's line **"Förhandsvisa"** and **"Publicera"**. As soon as you change something, the state is joined by **"Osparade ändringar"**, and "Publicera" gives way to **"Ångra ändringar"** and **"Spara ändringar"**; see [Saving your changes](#saving-your-changes) and [Preview and publish](#preview-and-publish).

### The canvas

The canvas is the entrance as its reader meets it, at the whole width beside the panel. **"Dator", "Platta", "Telefon"** at the top of the panel draw it at those widths. **"Visa som"** chooses the view you work on when there are several, and **"Ny vy"** beside it adds one. Under it come the view's sections, each with its heading and its line, which you write where they stand, and at the end of the heading's line its buttons; then each card as the reader sees it; and **"Nytt avsnitt"** under the last section. A section's cards and figures stand in one grid, as the reader gets them: in a section with a figure, every card takes a figure's cell. A new entrance says "Ingången har inget innehåll ännu" with "Lägg till ett avsnitt", and an empty section "Inget i avsnittet ännu. Välj Lägg till, eller dra hit ett kort."

Each card says what it is and where it is from ("Vy · HR-systemet" for a view, "Åtgärd · …" for an action, "Verktyg · …" for a tool that is filled in and started), its name and the line under it, and has its handle, "Flytta …", at its top end. A card may carry a mark under it:

- **"Visas inte för dig"**: the thing does not show for you. It may be switched off or removed in its system, or something you may not use yourself. Whoever may use it still sees it, and whoever may not never sees the card. Another editor may have placed it; you cannot place it again yourself.
- **"Eneo svarar inte"** (with the system's own name): Clew got no answer from the system the assistant or the tool lives in, so it cannot tell what the thing is called or whether you may use it. The card is called by what it is and where it is from ("Verktyg från Eneo") and stays where it stands; it is named again the next time the page is read and the system answers. Nothing is wrong with the card. If it stays, the connection to the system is what to look at, under Administration › Anslutna system.
- **"Erbjuds ingen läsare"**: nobody who may read the entrance may use it now, so the card shows for none of them.
- **"Erbjuds 198 av 212 läsare"**: only some of the readers will see it.

The two "Erbjuds" marks are said only when five or more people may read the entrance. When a system's administrator is about to take in a changed declaration that would make cards stop showing, Administration › Anslutna system warns them, card by card ("2 kort i ingångar slutar visas"). Nothing repairs a card: the editor replaces or removes it.

### Selecting a card

Click a card, or move to it with Tab and press Space or Enter: it is selected, and its fields open in "Egenskaper". Press it again to let it go. Nothing inside a card is followed or pressed on the canvas. On a phone the panel is folded away: **"Redigera ingången"** in the head opens it over the window, and a card selected opens its fields there.

### Moving sections and cards

Drag a card to another place in its section, or into another section of the view; drag a section by its handle, "Flytta avsnittet …", to another place in the view. A card can be taken anywhere on it: it is picked up once the pointer has moved a little, so a click still selects it. On a touch screen, hold your finger still on it for a moment first. What you carry takes the size of the place it would land in, so a card carried into a section of figures is drawn as a figure's cell before you let go.

With the keyboard, move to a handle and press Space or Enter to lift what it carries ("Lyft: …"), move it with the arrow keys, and press Space or Enter to put it down, or Escape to put it back ("… står kvar där det stod."). Each new place is said ("Fakturor, plats 2 av 4 i Verktyg.").

You never have to drag. Beside every handle stand the buttons that move a section a place, "Flytta upp avsnittet …" and "Flytta ned avsnittet …"; a card's are in "Egenskaper", "Flytta … tidigare" and "Flytta … senare", and "Avsnitt" there moves it last into another section. In "Innehåll" each section's row has a handle and the same buttons.

### Innehåll and Egenskaper

The panel has two tabs.

**"Innehåll"** holds:

- **"Lägg till"**: "Avsnitt" ("En rubrik och det som hör till den"), "Från anslutna system" ("Verktyg, siffror, assistenter och åtgärder"), "Vägledningssida" ("En sida du skriver här, från block") and "Länk" ("En adress utanför ingången"). What you add here goes in the view's last section; what needs a section says "Lägg till ett avsnitt först." while the view has none.
- **"Avsnitt i vyn …"**: the view's sections in order, each with what it holds ("2 siffror, 3 kort"), its handle and its buttons to move it up, move it down and remove it. Pressing a section's row takes you to its heading on the canvas.
- **"Ingångens sidor"**: every guidance page of the entrance; see [Write a guidance page](#write-a-guidance-page).

**"Egenskaper"**, with a card selected, holds:

- What it is and where it is from, its name, and "Namnet kommer från HR-systemet och ändras där." A card's name is its system's own and cannot be changed here. A guidance page's card is named by the page's title, which is changed in the page's editor ("Öppna sidan"). A link's **"Namn"** and **"Adress"** are yours.
- **"Rad under namnet"**: "Det läsaren ser under kortets namn." For a thing you add from a connected system it starts empty: what a system says about its own thing is written for the assistant, so the line is yours to write for your readers.
- A link's "Namn" and "Adress", and "Rad under namnet", change the card on the canvas as you type.
- **"Avsnitt"**: choosing another section of the view moves the card last into it ("Kortet flyttas sist i avsnittet du väljer.").
- What you are told of it: "Erbjuds 198 av 212 läsare" ("Bara de som får använda verktyget i sitt system ser kortet."), "Avgörs i Eneo" ("Eneo avgör för varje läsare om kortet visas."), "För få läsare för att räknas", "Visas inte för dig" or "Erbjuds ingen läsare", each with what it means.
- Where it stands, "Kort 1 av 6 i Verktyg", with "Flytta tidigare", "Flytta senare" and "Ta bort".

With nothing selected, "Egenskaper" holds the entrance's own fields: "Ingången" with **"Namn"** and **"Beskrivning"** ("Raden under ingångens namn."), **"Vem får läsa ingången"**, **"Vyer"**, and **"Redaktörer"**, which are shown and not changed here: "Vilka som håller ingången ändras av en administratör, under Administration › Ingångar."

### Saving your changes

Nothing you change in the workspace or in a guidance page's editor is saved until you press **"Spara ändringar"**. Every change, on the canvas, in the panel, in a dialog and in a page's fields as you write, is drawn at once and held, and the head says "Osparade ändringar". What you have changed goes with you between the entrance's workspace, its guidance pages' editors and the page where you choose cards for a page, so you can change the entrance and several of its pages and save them all at once, from any of them.

- **"Spara ändringar"** saves everything you have changed into the entrance's draft at once. First Clew checks what it can see would be refused, in the whole entrance and its pages: an entrance or a view without a name, a section without a heading, a link without a name or with an address that does not begin with `http://` or `https://`, and on a guidance page what a block requires, such as a test's one right answer or an outcome for every result. The first such thing is said at its field ("Inte sparat. Ge avsnittet en rubrik."), and you are taken there, to the page it is on if it is another; nothing is sent. Once saved, Clew says "Ändringarna är sparade i utkastet." If Clew refuses what you sent, it says why under the head ("Ändringarna sparades inte. … Det du har ändrat står kvar."), and nothing you wrote is lost; it cannot point at the field, so look for what it names.
- **"Ångra ändringar"** asks first ("Ångra ändringarna?": "Det du har ändrat sedan du sparade senast tas bort, och ingången visas som den är sparad."), then lets go of everything you have changed since you last saved.
- **Leaving with unsaved changes.** Moving between the entrance's own pages (its workspace, a guidance page's editor, the page that chooses cards) does not ask, since your changes go along. A link that leads out of them, "Till ingången", "Ingångar" and the header's places among them, asks "Spara ändringarna?": "Stanna kvar", "Gå vidare utan att spara" or "Spara och gå vidare". Closing or reloading the tab gets the browser's own question. The browser's Back and Forward buttons do not ask: your changes stay held while you are signed in and are there when you come back to the entrance, but save before you use them.

Saved changes are in the draft, not yet with your readers: see [Preview and publish](#preview-and-publish).

### Place things from connected systems

"Från anslutna system", in the panel's "Lägg till" or in a section's own "Lägg till", turns "Innehåll" into what you may add to that section: **"Lägg till i …"**, "Du ser det du själv får använda." It is everything the connected systems offer that you yourself may use, and nothing else. Search it by name or system ("Namn eller system"), and narrow it by system ("Från alla system"). Each row is the thing's name, its kind and system ("Vy · Ekonomisystemet") and how many of the entrance's readers it is offered to:

| The kind | What it is | The reader gets |
|---|---|---|
| Verktyg | A view that opens without anything to fill in, an action that stands by itself, or a tool of a connected system | The view on its own page, with the entrance as the way back; the action's dialog, whose last button makes the work item; or the tool's page |
| Siffra | A key figure of an area | A tile with its value, at most four in a view |
| Assistent | Another system's assistant | A new conversation with that assistant |

| It says | It means |
|---|---|
| "Erbjuds 198 av 212" | Of the 212 people who may read the entrance, Clew would offer it to 198 |
| "Erbjuds alla 212" | All 212 who may read the entrance |
| "Avgörs i" and the system's name | An assistant or a tool: only its own system can say who may use it |
| "För få läsare för att räknas" | Fewer than five people may read the entrance, too few to count without telling what one person may use |

It is a count and names nobody. It says who Clew would offer the thing to, not who has access in the system itself, which answers only when asked as each person. Placing a thing gives nobody access to it: a reader who may not use it never sees its card.

"Lägg till" puts the thing in the section at once, selected on the canvas, and its row says "Tillagd"; you stay on the row, so the next is added from where you are. The same thing may stand in another section or view too. "Tillbaka" leads back to "Innehåll".

A section holds at most 40 cards, a view at most 20 sections and four figures, and the entrance at most 200 cards in all.

### Sections

"Avsnitt" in "Lägg till", or "Nytt avsnitt" under the last section, adds a section last in the view with an empty heading, where the cursor stands so you can write it ("Ett nytt avsnitt står sist i vyn. Skriv dess rubrik."). A section's heading and its line are written where they stand: click the heading, or the line ("Rad under rubriken (valfri)" while it is empty), and write. Enter keeps what you wrote, and Escape puts back what was there when you started. A section must have a heading before it can be saved. At the end of a section's heading line are its buttons:

- **"Lägg till"**: "Från anslutna system", "Vägledningssida" (a new page, see [Write a guidance page](#write-a-guidance-page)), "Sida i ingången" and "Länk", each into this section.
- The handle, "Flytta avsnittet …", and "Flytta upp avsnittet …" and "Flytta ned avsnittet …"; see [Moving sections and cards](#moving-sections-and-cards).
- "Ta bort avsnittet …": a section that holds cards asks first ("Avsnittet och de 3 korten i det tas bort.").

**"Sida i ingången"** ("En sida som ingången redan har") is a card to a page the entrance already has. Choose the page; one the section already leads to is shown and not offered again, and the same page may stand in other sections and views. With no page, or a card to every page already in the section, the choice says why it cannot be made.

**"Länk"** asks for its **"Namn"**, its **"Adress"** (beginning with `http://` or `https://`) and a **"Rad under namnet"**. A link opens in a new tab and says so.

A card added from a dialog stands in its section at once, selected.

### Views

A view is what one group sees first when it opens the entrance: managers might get "Chef" and someone new in the role "Ny som chef". "Ny vy", beside "Visa som" or under "Vyer" in "Egenskaper", asks for the view's **"Namn"**, as it stands in the reader's choice "Visa som", and **"Visas först för"**. Press a view's row under "Vyer" to change it ("Ändra vyn"), and use its buttons to move it up or down or remove it; removing one that holds sections asks first, since what is in it goes with it. An entrance has at most six views, and needs at least one before it can be published.

Which view opens first for a reader is decided in this order: the first view in the list whose "Visas först för" names the reader's role, unit or group, wherever a view for everyone stands; otherwise the first view for everyone; otherwise the first view. Every reader may choose any of the views under "Visa som".

### Readers

"Vem får läsa ingången", in "Egenskaper" with nothing selected, is "Alla som är inloggade", or "Endast valda" by role, unit and group, and is saved with your other changes. Someone who is not among them, and does not keep the entrance, cannot open it: the field says "Den som inte är med ser ingångens namn under Ingångar men kan inte öppna den." Once published, its name and line are shown to everyone signed in on the overview "Ingångar" ([D171](../decisions/D171-every-published-entrance-is-named-to-everyone-on-an-overview-and-opened-only-by-those-it-is-for.md)), marked "Du har inte tillgång till den här ingången." for those who may not open it; its address answers them as an address nobody made. Nothing else of it is shown to them, not whom it is for. A view's "Visas först för" decides only which view opens first, never who may read.

## Write a guidance page

"Vägledningssida", in the panel's "Lägg till" or a section's, opens **"Ny sida"**: the page's **"Rubrik"**, its **"Adress"** (offered from the title; the page is reached at `/entrances/<ingång>/<sida>`) and the **"Rad under namnet"** on its card. "Lägg till" puts the page and its card in the section, with your other changes ("Den sparas med dina andra ändringar."), and selects the card. Open the page's editor from its row under "Ingångens sidor" in "Innehåll", or with "Öppna sidan" in the card's "Egenskaper", and write the page before you save: everything is saved together. "Ingångens sidor" lists every page of the entrance, with where cards lead to it, a page no view places among them; "Sida i ingången" in a section places such a page. "Ta bort sidan …" asks first and says which cards go with it. A page's card selected on the canvas has "Öppna sidan" in "Egenskaper".

The page's editor (`/admin/entrances/<ingång>/pages/<sida>`) has the page's head (the way back to the entrance's workspace, named by the entrance, the title, the entrance's state, and "Förhandsvisa" at the end of the title's line), the canvas, and beside it the panel:

- **"Dator", "Platta", "Telefon"** draw the canvas at the width a reader gets.
- The tab **Block** holds "Lägg till", the kinds of block you may add, each with a line that says what it is for, and "Sidans block", every entry of the page in order with buttons to move it up, move it down and remove it. "Sidans rubrik och adress" comes first and opens the page's own fields.
- The tab **Egenskaper** holds the fields of the entry you selected, on the canvas or in the list.

A new entry goes after the one selected, filled with words for you to write over ("Skriv texten här."). The canvas shows the page as its reader will meet it. On a phone the panel is a dialog, opened by "Redigera sidan".

**Saving.** The page's editor saves as the workspace does: an entry added, moved or removed, a choice (a tone, a layout, a right answer, a role) and what you write in a field are drawn at once and held with the entrance's other changes, the head says "Osparade ändringar", and **"Spara ändringar"** and **"Ångra ändringar"** stand at the end of the title's line; see [Saving your changes](#saving-your-changes). There is no "Spara" under an entry's fields. A removal asks first ("Ta bort notisen?").

**Parts.** "Ny del" divides the page: a **"Rubrik"** and a **"Kort namn"**, at most 24 characters, which is the part's name in the page's own menu, "På den här sidan". Everything after a part until the next is that part's.

**The page's address** may be changed in its own fields. The old address of a published page stops working when the entrance is published again.

## The kinds of block

| In "Lägg till" | What it is for | What you fill in | What the reader gets |
|---|---|---|---|
| "Text" | Stycken, listor, mellanrubriker och citat | The text, in [Markdown](#what-a-text-may-hold) | The text |
| "Notis" | Viktigt att veta, ett tips eller en varning | "Ton" ("Viktigt att veta", "Tips", "Varning"), "Rubrik", "Text" | A banner that says its tone in words |
| "Kort" | En grupp kort, med eller utan länk vidare | "Hur korten visas" ("Sida vid sida", "Steg i ordning", "Utfällbara"); "Lägg till kort": "Skrivet kort" ("Rubrik", "Siffra", "Text"), "Sida i ingången", "Länk", or "Något som redan finns" (a view or an action) | Cards side by side, numbered steps or fold-outs; a card that leads somewhere opens it |
| "Jämförelse" | Gör så och undvik, eller före och efter | Two columns, each "Rubrik", "Markering" ("Ingen", "Bra", "Inte bra") and "Text" | Two cards side by side, the mark named in words |
| "Checklista" | Punkter i grupper, med räknare | "Grupper", each with a "Rubrik" and its points ("Punkt", "Rad under punkten") | Boxes to tick, a count and "Nollställ". The ticks stay in the reader's own browser and are seen by nobody else |
| "Väljare" | Välj en situation, som lista eller flikar | "Vad läsaren väljer", "Visas som" ("En lista att välja i", "Flikar"), and each "Val": "Namn", "Rubrik över det som gäller", "Det som gäller" | The choices, and what holds for the one chosen |
| "Frågor med utfall" | Ett test, eller en bedömning med resultat | "Hur svaren räknas" ("Rätt svar, ett test" or "Poäng, en bedömning"); the questions, each answer right or wrong, or with its "Poäng" and perhaps an "Utfall" of its own, and a "Förklaring"; the outcomes, each for a range of right answers or of points | All the questions, "Visa resultat" and "Börja om". The result is worked out in the reader's browser and sent nowhere |
| "Text att kopiera" | En mening eller en prompt | "Vad texten är", "Text att kopiera" (plain text, copied as it stands) | The text with "Kopiera" |
| "Kontaktperson" | Rätt person ur katalogen för läsaren | "Roll" ("Läsarens chef", or a position the directory provides), "Vad personen är för läsaren" | The person who holds the role nearest the reader, with how to reach them |

**A card that leads to something of a connected system.** In a group of cards, "Lägg till kort" › "Något som redan finns" opens **"Lägg till från anslutna system"**, a page of its own for that group: the views and actions you yourself may use, searched by name or system and narrowed by "Från" and "Sort", each row with its name, "Sort", "Från", "Erbjuds ingångens läsare" and "Bland korten". "Lägg till" places a card in the group, what is already there says "Tillagd", and "Klar" leads back to the page's editor with the group selected.

**Questions with an outcome** must give every reader an answer, and the editor checks it as you write: every outcome must be reachable, no two outcomes may share a result, and with points every sum the answers can give must fall in an outcome's range, unless an answer leads to an outcome of its own. Beside the outcomes the editor shows the sums no outcome holds, two outcomes that share a result and an outcome nothing reaches. In a test, each question has exactly one right answer.

**A contact person is a role, never a named person.** "Läsarens chef" is whoever leads the reader's own unit, or else the nearest unit above it that someone else leads. A position is whoever holds it nearest the reader in the organisation. Each reader sees their own; the reader is never their own contact, and where nobody holds the role for a reader, the block is not shown to them. Positions are offered only when the directory provides them. Nothing about the person is kept in the entrance.

Two kinds of block are in the format and not offered yet: **"Filer"**, since where a file or a picture is kept is not settled, and **"Assistent"**, since whether a page's text may be given to an assistant is not settled.

## What a text may hold

Every field that takes Markdown says the rule under it:

> Skrivs i Markdown. Länkar får gå till https://, http://, mailto: eller en sida i Clew. Inga bilder, ingen HTML, inga listor med rutor att kryssa i (de görs med en checklista) och inga rubriker på nivå 1 och 2 (de görs med en ny del).

So a text may hold paragraphs, **bold** and *italic*, ~~strikethrough~~, lists and numbered lists, quotations, tables, code, and headings from the third level (`### Rubrik`). A link may go to an address beginning with `https://`, `http://` or `mailto:`, to a page in Clew (a path such as `/people`, not under `/api/`), or to a part of the same page, written `#` and the part's id; the editor does not show a part's id, which is in the exported file. An address written bare, or in angle brackets, becomes a link. A link to the web opens in a new tab.

A text block holds at most 12 000 characters, and the text of a notice, a card, a column, a choice, an explanation or an outcome at most 4 000. The server also bounds what a text may cost to read: at most 200 of each of `[` and `]`, 400 runs of `*`, `_` and `~`, 20 lines of nothing but `=` or `-`, and 32 levels of quotations, lists and emphasis inside each other. A text is checked by the server when "Spara ändringar" sends it, and a refusal is said under the head, in the server's words, which name the rule broken but not the field; what you wrote stays held. The whole rule is in the [reference](../reference/entrances.md#what-a-text-may-hold).

## Preview and publish

**"Förhandsvisa"** in the workspace's head draws the entrance whole, as a reader who may use everything in it would meet it, without the panel, with what you have changed and not yet saved. A line at its top says what a preview cannot show: "Varje läsare ser bara det som hen själv får använda. I siffrorna ser varje läsare sitt eget värde." Every section that holds something and every card in it is drawn. A card to a view leads to the view with the workspace as its way back, a guidance page's card leads to the page's editor, a link opens in a new tab, and an action's or an assistant's card says "I förhandsvisningen startas inget. Läsaren gör det från ingången när den är publicerad." A thing you may not use yourself is drawn too, marked "Visas inte för dig", and its card leads nowhere: pressed, it says "Du får inte använda det här själv, så kortet leder ingenstans i förhandsvisningen." One whose system did not answer is marked with that instead ("Eneo svarar inte") and says "Eneo svarar inte just nu, så kortet leder ingenstans i förhandsvisningen." A figure shows your own value where you have one, else "–". "Förhandsvisa" again goes back to editing. In the page editor, "Förhandsvisa" draws the page whole with its own menu.

Readers are only ever given what was last published. Until the entrance is first published, it is listed under "Verktyg" for nobody, and its address shows "Ingången finns inte", as an address nobody made does. **"Publicera"** in the workspace's head (not in the page editor) publishes the whole draft as it is saved, its guidance pages with it, and says the entrance's name with "är publicerad. Läsarna ser nu ingången så som den ser ut här." It stands there while nothing is unsaved; while something is, save it first. When there is nothing to publish it is disabled and says why: "Det som är sparat är redan publicerat.", or, for an editor of an entrance an administrator publishes, "Den här ingången publiceras av en administratör." From then on the entrance is listed under "Verktyg" › "Ingångar" for everyone among its readers (its editors may open it too, but it is not listed for them unless they are readers), opens at the view meant for them, and shows each reader only the cards they may use. "Till ingången" opens it as a reader does.

What you change after that stays in the draft until you publish again; the state says "Ändringar är inte publicerade". The states are "Utkast" (never published), "Publicerad" and "Ändringar är inte publicerade".

## When someone else saved first

Two editors may work on one entrance. Every save is made against the draft as you last read it, so when someone else has saved since, Clew refuses yours, and the workspace or the page editor stops: a warning says "Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen." with "Läs in igen", and every field and button says why it waits ("Någon annan har ändrat ingången. Läs in den igen innan du ändrar något."). Nothing of yours is sent over their change. What you changed stays on the page until then ("Dina ändringar är inte sparade och står kvar här tills du läser in ingången igen. …"), so you can see it and note it down. "Läs in igen" reads the entrance as it is now and lets go of what you had not saved; then make your change again.

## Export an entrance, and take one in from another installation

"Hantera" › **"Exportera"** on Administration › Ingångar downloads the entrance's draft as a file, `<adress>.entrance.json`: its views, sections, cards, guidance pages and readers. Its editors are not in it. Everyone who keeps the entrance may export it. It is also how one municipality hands an entrance to another.

To take one in, the administrator chooses the file under **"Från en exporterad fil"** on the page "Ny ingång" (at most 3 MB). The field says what will be taken in ("2 vyer och 3 sidor tas in."), and the name, the address and who reads it are offered from the file until you choose your own. "Skapa och börja redigera" makes a new entrance as a draft, kept by the editors you chose, or by nobody but the administrator. Clew holds the file to every rule a draft is held to and says what it refuses at the file. What the file points at that this installation does not have is kept and marked "Visas inte för dig" until an editor replaces it or removes it. The readers and the views' "Visas först för" name units and groups by the other installation's ids, which name nothing here: choose the readers on the page, and each view's "Visas först för" in the workspace, before publishing.

The file's format is published as JSON Schema; see the [reference](../reference/entrances.md#the-document).

## For a reader: the overview, the star and Mina verktyg

**"Ingångar"**, at `/entrances`, lists every published entrance, for everyone signed in, each by its name and the line under it. Those you may open stand first, and the whole card leads to the entrance. The others are named with "Du har inte tillgång till den här ingången." and cannot be opened: an entrance is for its readers, chosen by role, unit or group. You reach the overview by "Alla ingångar" under "Verktyg", by "Ingångar" in an entrance's trail at the top of its page, and from "Mina verktyg" on Start while nothing is starred. If you keep an entrance, "Hantera ingångar" on the overview leads to Administration › Ingångar, and an administrator also has "Ny ingång" there. An entrance that is not yet published is not on the overview, not even for its editors.

Every card and figure of an entrance has a star at the end of its top line. Press it ("Lägg till … i Mina verktyg") and the thing stands on your Start under **"Mina verktyg"**, first among Start's blocks, drawn as it is on its entrance and leading where it leads there; Clew says "Tillagd i Mina verktyg". Press it again, on the entrance or on Start ("Ta bort … från Mina verktyg"), to take it away; Clew says "Borttagen från Mina verktyg". On Start the card stays where it is, its star unpressed, until you leave Start, so a star taken away by mistake is put back by pressing it again; the next time you come to Start it is gone. Things you have starred stand in the order you starred them, at most 24 of them; one thing starred in two entrances stands twice, named with its entrance. "Alla verktyg" beside the heading leads to every tool you may open. With nothing starred, Start says "Stjärnmärk ett verktyg i en ingång, så står det här. Alla finns under Ingångar.", with a link to the overview.

A star gives you no access. Each time Start is read, a starred thing is checked as the entrance checks it: one you may no longer use, one no longer in its entrance, and one in an entrance you may no longer read, is not drawn. It comes back if the rights do. No other person sees your stars in Clew; the audit trail records that a star was set or taken away, with the entrance and the kind of thing.

## What is not built

- Files and pictures on a page, and an assistant on a page, wait for their questions.
- An entrance has no assistant of its own, and there is no choice of where an entrance shows: it is always under "Verktyg" › "Ingångar". On Start stand only the single things a reader has starred.
- A star under "Alla verktyg", an order of your own for "Mina verktyg", and a star on a whole entrance.
- An entrance cannot be kept off the overview "Ingångar", and the overview does not say whom an entrance is for to someone who may not open it.
- A guidance page's group of cards is still filled with things of connected systems on a page of its own, not in the panel.
- Views are not dragged: they are moved with their buttons under "Vyer".
- The browser's Back and Forward buttons do not ask before leaving the entrance's pages with unsaved changes; your changes stay held until you come back.
- When Clew refuses a save, it says why under the head, and cannot point at the field.
- For an editor outside an entrance's readers, the way back from a tool or a view opened from the entrance says "Tillbaka", not the entrance's name.
- The assistant does not change an entrance or a page. "Fråga AI" on an entrance is told the entrance, the view open and the cards on it the reader may use, by their names, never the lines you wrote under them; on a guidance page it is told the page's title and not its text. A tool on the entrance the assistant may fill in for the reader who asks: the answer then carries a card with the tool's name and what was filled in, which opens the tool with its form filled in ("Granska och kör"), and the reader checks it and presses "Kör" themself. The assistant never runs a tool. What it filled in stays with the answer, so the card reads the same when the reader returns to the conversation. An assistant on the entrance is named to "Fråga AI" as one the reader may ask; Clew's assistant does not send a question to it from beside the entrance, where a page stands open. From Start's line and "Ny fråga" it may, at once where an administrator has allowed that for the assistant's system and after the reader's yes elsewhere.
- Search does not find an entrance or a guidance page.
- Once saved, nothing is undone, and there is no history beyond the audit trail. "Ångra ändringar" lets go only of what is not yet saved.
- No manual pass with a screen reader has been made of any of it, and the workspace as it now is, with its headings written in place, dragging and "Spara ändringar", has not yet been tried in a running installation.
