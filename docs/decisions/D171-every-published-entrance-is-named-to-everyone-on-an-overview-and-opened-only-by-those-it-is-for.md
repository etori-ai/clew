# D171 · Every published entrance is named to everyone on an overview, and opened only by those it is for

**Status:** provisional (product owner, 2026-12-05: "en huvudsida för alla ingångar … den saknar jag", "Bygg det direkt", and on who sees what: "jag tror att man ska se alla. Men vissa kanske inte går att använda pga roll osv"; accepted when people in an installation have used the overview to find their entrances and the product owner has settled whether everyone should see all) · **Date:** 2026-12-05 · **Area:** product, ui

Written under the working number D171; the number is taken from the index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Context.** Since [D165](D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md)
an entrance was reached from the menu "Verktyg", under the heading "Ingångar", which listed the entrances whose
audience the person is in ([D169](D169-an-entrance-is-edited-where-it-is-read-in-the-workspace-its-guidance-pages-have.md)
item 5 as amended), and from nowhere else. Someone outside an entrance's audience did not learn that it existed: its
address answered as one nobody made, and the field where its readers are chosen said so ("Den som inte är med ser inte
att ingången finns, inte ens med adressen."). Trying the entrances on 2026-12-05, the product owner missed a page that
gathers them ("en huvudsida för alla ingångar … den saknar jag") and asked for it at once ("Bygg det direkt"). Asked
who should see what on it, they answered: "jag tror att man ska se alla. Men vissa kanske inte går att använda pga
roll osv".

**Decision.**

1. **An overview of the entrances.** "Ingångar" is a page of its own at `/entrances`, a register of cards as Alla
   verktyg is: every published entrance, for everyone signed in, each by its published name and the line under it.
2. **Named to everyone, opened by those it is for.** An entrance the person may read (in its audience, or keeping
   it, D169 item 5 as amended) is a card that leads to its page; those stand first. Every other published entrance is
   drawn with its name and line and why it cannot be opened ("Du har inte tillgång till den här ingången."), and
   nothing else of it: no address, no audience, no editors and nothing of what it holds.
3. **Its address still answers as unknown.** An entrance's own address, and its guidance pages', answer someone who
   may not read it as an address nobody made, as before. The builder kept it so: answering otherwise would let anyone
   probe which addresses exist. The overview tells such a person what its card says and nothing more.
4. **The ways there.** Under "Verktyg", the group "Ingångar" ends with "Alla ingångar" for everyone, after the
   entrances listed for the person; an entrance's page has a trail that names the overview ("Ingångar"); and Start's
   "Mina verktyg", with nothing starred, leads there. `overview` is reserved as an address, as `new` is.
5. **The readers' words.** Where who reads an entrance is chosen (the workspace's "Vem får läsa ingången", and "Vem
   den är för" on the page that makes an entrance), "Endast valda" says that others see the entrance's name under
   Ingångar and cannot open it.

**As built** (2026-12-05, on the branch `entrances-step-3`; the code is what binds):

- `GET /api/entrances/overview` (`overview` and `accessOf` in `apps/server/src/modules/entrances/usecases.ts`;
  `EntranceOverviewSchema` and `EntranceOverviewRowSchema` in `packages/contracts/src/entrances.ts`) answers
  `entrances`, a row per published entrance whose document fits the contract, and `makes`, whether the person holds
  `admin.entrances`. A row is `name`, `line`?, `access` and `slug`?: `access` is `reads` when the person is in the
  entrance's audience, `keeps` when they keep it and are outside its audience, and `none` otherwise, which is exactly
  what `mayRead` lets them read; `slug` is given only when `access` is not `none`. The rows are in the order of the
  reader's list, by name in Swedish order and then by address. It is one read of every entrance's published name,
  line and audience and who keeps it, never a document after its revision has first been checked, and writes
  nothing. An entrance with nothing published is in no one's overview, its keepers' included. The route stands before
  `/api/entrances/<name>`, and `overview` is in `ENTRANCE_SLUGS_RESERVED`, so no entrance can be made at it.
- The page (`apps/web/src/pages/entrances.tsx`): the title "Ingångar" with how many there are ("3 ingångar"), and
  the cards in the board's card grid, those the person may open first, each the whole card a link to its page. A
  card of an entrance the person keeps without reading it says "Du håller den här ingången." A card the person may not
  open is a plain card in the muted variant, named as a group, with "Du har inte tillgång till den här ingången." in
  it in full contrast; it takes no focus and leads nowhere. Astryx's clickable card, disabled, was not used: it is
  drawn at half opacity, which failed contrast for the reason in it. "Hantera ingångar", leading to Administration ›
  Ingångar, stands on the title's line for whoever keeps an entrance, and "Ny ingång" for whoever holds
  `admin.entrances`. With nothing published the page says "Ingen ingång är publicerad ännu.", with "Skapa en
  ingång" for whoever may make one. A read that fails says so with "Försök igen". "Fråga AI" asks about the page.
- The menu: "Alla ingångar" ends the group "Ingångar" under "Verktyg" for everyone, so the menu is there for a
  person with no tool and no entrance too; it names the menu's button while its page is open; on a phone it is a row
  of "Meny".
- An entrance's page has the trail "Du är här": the site's name, "Ingångar" and the entrance.
- Start's "Mina verktyg" with nothing starred: "Stjärnmärk ett verktyg i en ingång, så står det här. Alla finns
  under Ingångar.", the last word the link.
- The readers' words: in the workspace "Den som inte är med ser ingångens namn under Ingångar men kan inte öppna
  den."; on the page that makes an entrance "Välj roller, enheter eller grupper. Andra ser ingångens namn under
  Ingångar men kan inte öppna den."

**Why.** The product owner missed a page that gathers the entrances, and thought that everyone should see them all,
while some may not be usable because of a person's role and the like.

**Not established.**

- The product owner said "jag tror": whether everyone should see every entrance is not settled.
- Only an entrance's name and line are shown to someone who may not open it: not the roles, units or groups it is
  for, so they are not told whom to ask or how to get access.
- Whether a department should be able to keep an entrance off the overview, one whose existence is itself
  sensitive: there is no such setting, and none was asked of the owner.
- An entrance's address still answers as unknown to someone who may not read it, so a person who follows a link to
  an entrance named on the overview is told "Ingången finns inte".
- The browser scenarios run on a mocked API; no manual pass with a screen reader has been made.

**Replaces.** In [D165](D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md):
the rule of the design it adopts that an entrance the person is outside the audience of is unknown to them
([the system design](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md), section 6: "An
entrance the actor is outside the audience of reads as unknown"), by which someone outside an entrance never learned
that it existed. It now holds for an entrance's address and what it holds, and not for its existence: its published
name and line are named to everyone. Item 8 ("Where things are") gains the overview at `/entrances`, its row "Alla
ingångar" under Verktyg and the trail. And the words of the field where an entrance's readers are chosen since step 1,
"Den som inte är med ser inte att ingången finns, inte ens med adressen.", with those of the page that makes an
entrance, "Andra ser inte att ingången finns."
