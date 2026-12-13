# D178 · An entrance is a page per profession that its department keeps, made of closed kinds of item and of block

**Status:** provisional (product owner, 2026-12-02; nothing is built; accepted when two entrances are published in an installation by their own departments: one for managers, made of things of connected systems, and the communication department's guide moved in with its pages; amended 2026-12-04: an entrance is edited where it is read and Administration › Ingångar holds less, [D169](D169-an-entrance-is-edited-where-it-is-read-in-the-workspace-its-guidance-pages-have.md), and items 8 and 9 no longer say that nothing of an entrance stands on Start and that nothing about a person is kept, since a person's starred things do and are, [D170](D170-a-person-stars-single-things-of-entrances-and-they-stand-on-start.md); amended 2026-12-05: someone outside an entrance's audience no longer fails to learn that it exists, since every published entrance is named by its name and line to everyone signed in on an overview at `/entrances`, which item 8's places gain, while its address still answers them as unknown, [D171](D171-every-published-entrance-is-named-to-everyone-on-an-overview-and-opened-only-by-those-it-is-for.md)) · **Date:** 2026-12-02 · **Area:** product, ui

Written on 2026-12-02 under the working number D165, since branches not yet on `main` used the numbers before it.
Renumbered D178 on 2026-12-13, when `main` had come to hold another D165 and the numbers up to D177 were taken on the
branches stacked on this one; the number is taken from the index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Decision.** Clew gets audience entrances ("ingångar"): a page per profession or task that gathers what that group
needs from every connected system, with guidance written for it. The design is
[the system design for entrances](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md),
sections 1 to 12, and the canvas it names.

1. **An entrance is Clew's own, and bounded.** It is an owned module, `apps/server/src/modules/entrances/`, shaped
   as the appearance module is. Asked how wide the exception to "not an intranet" and "not a page builder" is, the
   product owner chose the bounded one:
   - a guidance page exists only inside an entrance;
   - a page is made of a closed list of blocks, and an entrance of a closed list of kinds of item;
   - no news, no feed, no free layout, and no page that stands outside an entrance.

   Everything else in the vision's "What Clew is not" stands, and the shared header's places and pages still come
   from a connector ([D88](D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)).
2. **The kinds of item:** a view, a figure, an assistant, an action, a tool
   ([D175](D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md)), a guidance page
   and a link. An item stores what it points at and nothing of it: the name is the source's, the line under it is
   the editor's, and an item that resolves to nothing for a reader is not drawn. Placing a thing gives no access.
3. **The kinds of block:** text, notice, cards, comparison, checklist in groups, chooser, questions with an outcome,
   text to copy, files, contact person and assistant, with a figure, steps and a fold-out as options of a block.
   They are the eleven the communication department's guide was found to need, page by page
   ([the check](../reviews/2026-12-01-the-communication-guide-page-by-page-against-the-sketch.md)). A new kind of
   item or of block is a numbered decision.
4. **One document per entrance, as a draft and as published.** A TypeBox schema in `@clew/contracts` is its
   contract. Every change is one transaction with its audit row (`entrance.change`, `entrance.publish`,
   `entrance.editors`), which carries the entrance, the revision and the kinds and references touched, never a
   text.
5. **Views and audiences.** An entrance has views, each naming the audience it opens first for; anyone in the
   entrance's audience may look at the others. Audiences and editors are tested by the one rule for audiences, as
   it stands when the pull request [etori-ai/clew#177](https://github.com/etori-ai/clew/pull/177) has landed (its record's working number is D160): an audience that names a
   unit reaches everyone who belongs to it or leads it. The product owner chose to build on that and not on the
   primary unit alone, so the build begins when that change is on `main`.
6. **Who may do what.** A new capability, `admin.entrances`, makes and removes an entrance and sets its editors.
   Editors are an audience (a unit, a group, a role), so a department keeps its entrance without being system
   administrators. Editors publish themselves; whoever holds `admin.entrances` may keep publishing of one entrance
   to fewer. An editor is offered only what they may use themselves.
7. **The editor is shown how many are offered a thing.** The page for choosing things has a column "Erbjuds", for
   example "312 av 340", counted from the connector's audience and the capability's scope against the people the
   directory has pushed. For a thing of Eneo's it says "Avgörs i Eneo". It is a sum and names nobody.
8. **Where things are.** A reader's page is `/entrances/<name>`, a board as Start is; a guidance page is a page of
   its own under it; a thing opens where it already lives, with the entrance as the way back
   ([D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md)). Administration gets one section,
   "Ingångar". The menu under Verktyg also lists the entrances a person may read, under the heading "Ingångar",
   after the tools and before "Alla verktyg", each by its name and leading to its page; on a phone they are rows of
   "Meny" with the tools (product owner, 2026-12-02). It is the same for every entrance: there is no setting of where
   one shows, and nothing on Start. The views an administrator chose for the menu are unchanged.
9. **It holds nothing about people.** Editors are groups and units. A contact person is a role read from the
   directory when the entrance is read. A checklist's ticks stay in the reader's browser.
10. **Built in three steps.** First the entrance with items of connected systems, assistants and links, with
    actions through a way of their own to start. Then guidance pages and their editor. Then tools, when Eneo
    serves them (D175). Each step is shown before the next. The slices of each step, and what each is done
    against, are in [the build plan](../architecture/entrances-build-plan.md).

**The answers [D95](D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md) asks for.**
The checklist's Part 1 said no twice, to authoring editorial content and to letting an operator compose pages; both
lines are amended by this record and say what the exception is. Part 3 was written for a workflow between people,
and an entrance is not one: it is the installation's own content, as its theme and logo are
([D98](D98-the-installations-theme-and-logo-are-saved-in-clew-by-an-administrator.md)).

| Question | Answer |
|---|---|
| 1. It removes something | A department's own guide site, one per profession, and the lists of links that stand in for one |
| 2. The same everywhere | Yes. What differs between organisations is the document |
| 3. Work between people who use Clew | No. An entrance makes no work item. It leads to the places where work is done |
| 4. Small | One table, one document schema, and Astryx's page and `editor` templates |
| 5. Works with the model off | Yes |
| 6. Clew can carry it | Kept until an editor removes it; the draft and the published document, no history beyond the audit rows. Nothing about a person is stored, so nothing is erased or moved when a person leaves. Published guidance is not secret; a draft is read by its editors |
| 7. What reads this data today | Nothing depends on it |
| 8. A way in and out | An entrance is exported and imported as its JSON document, which is also how one municipality hands an entrance to another. References that do not resolve there are not drawn |
| 9. Behind capabilities | No, and none is wanted yet. What an entrance points at is behind capabilities; the entrance itself is a first-party page |
| 10. An installation can choose | An installation with no entrance has no section for them and nothing else changes |
| 11. Reviewed by someone who knows the domain | The communication department's guide is the source; its editors are the first to keep an entrance. Not yet shown to them |
| 12. The team accepts being its vendor | Yes |

**Why.** The product owner showed the communication department's guide on 2026-12-01 as the example of a place per
profession and said that it is one entrance of several, for development, water and waste and managers among them,
and that the goal is an interface that holds them all; that Clew is a general platform for many municipalities,
each of which will set up its own; and that entrances and their guidance pages are written in Clew. An honest
review found the entrance to be the one part of the design that Eneo has no counterpart to: a page per profession,
written guidance, and the views, figures and actions of an organisation's other systems
([the review](../reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 1). The
bound is what keeps the vision's line: a card that leads somewhere and guidance for a profession, and not an
intranet. The five choices of items 1 and 5 to 7 and of the status line were put to the product owner one by one on
2026-12-02.

**Not established.**

- Where a file or a picture on a guidance page is kept. Clew stores a logo today and nothing else of the kind.
- Astryx's `editor` template carries four styles of its own, which the repository's rule does not allow without a
  recorded gap in [D130](D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md). Settled
  before the second step.
- Whether a published page's text may be given to Clew's own assistant, which answers beside the page. D95's
  obligation that no free text of an owned domain reaches a model until the installation's rule is settled was
  written for records about people; guidance is not that, and nobody has said that it is exempt.
- A connector that renames a capability breaks every item that points at it. The editor is warned; nothing repairs
  it.
- No manual pass with a screen reader has been made of any of it, since nothing is built.

**Replaces.** Amends `docs/vision.md` under "What Clew is not" and Part 1 of
[the checklist](../maintainers/core-or-connector.md), both in this change. Refines D95: an owned thing may be the
installation's own content and not a workflow. [D40](D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md)
and [D152](D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md) stand for the menu; an
entrance is a further place a view is reached from, where an editor chooses its place, its order and its heading,
and the view still has one page. [D85](D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)'s closed
list grows by `admin.entrances` in the change that builds the check for it.
