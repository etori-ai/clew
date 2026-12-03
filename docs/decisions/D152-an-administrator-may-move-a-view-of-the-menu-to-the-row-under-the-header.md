# D152 · An administrator may move a view of the menu to the row under the header

**Status:** provisional (Oliver Borgström, 2026-11-30; built with unit tests and the menu's browser scenarios; tried by nobody outside the repository and not read with a screen reader; accepted when an installation has placed a real source's page in the row and people have used it); amended by [D167](D167-the-design-proposal-is-the-reference-for-clews-look-and-layout.md) (2026-12-03, provisional: a view moved to the row stands in "Mina verktyg" on Start once the row goes) · **Date:** 2026-11-30 · **Area:** ui

**Decision.** A view an administrator has chosen as a tool ([D40](D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md))
stands in one of two places: under "Verktyg" at the end of the row "Mina sidor", as before, or as a page of that row,
among Clew's own pages. The administrator chooses which, view by view. Nothing else about the row is theirs to choose.

1. **What can stand in the row.** Only a view that is in the menu: a read with a declared view that opens without
   input (`menuEligible`). The row's word is the menu row's label, the connector's own (`menu.label`, at most 24
   characters) or the read's title; the row draws no icon. A connector cannot ask for the row: the manifest has no field
   for it and the protocol is unchanged.
2. **How it is stored.** `row: true` beside `menu: true` in the capability's override (`CapabilityOverrideSchema`,
   `connector.capabilities`, the JSON column that already holds `menu`, `lens` and `column`; no migration). It is
   changed through the admin use case `update` with `row: { "<capability>": true | false }`
   (`apps/server/src/connectors/usecases/admin.ts`), one audit row `connector.row` per view that changed (`capability`,
   `to`, the label), in the same transaction as the change, live at once. `true` is refused for a view that is not in
   the menu, as the patch itself leaves it. A view taken out of the menu leaves the row with it, said in an audit row of
   its own; chosen for the menu again it is under "Verktyg".
3. **At most three** (`ROW_TOOLS_MAX` in `@clew/contracts`), across every connector of the installation, counted over
   the stored rows as the columns on "Alla" are (D97 item 4): in the saving transaction, over the rows read under the
   store's lock, so two administrators saving at once cannot both pass it. The fourth is refused in Swedish with
   nothing written.
4. **Who gets it** is who gets the menu row (`Registry.menu(actor)`, D40 item 4): a person in the connector's audience,
   while the connector is on and the read is switched on and in their scope. The entry carries `row: true`
   (`MenuEntrySchema`); a person outside the audience gets no entry and cannot tell the page exists.
5. **How it is drawn** (`useNav` in `apps/web/src/components/shell/nav.tsx`): a link of the row to the view's page
   (`/tools/<capability>`), after Samtal and before Administration, the placed views in Swedish alphabetical order. It
   is marked as Clew's own pages are while its page is open (`aria-current="page"`), and that page opens with no trail,
   since the row right above says where the person is (D130 item 17). It is not listed under "Verktyg", whose button
   keeps its own name while the page is open. On a phone it is a row of "Meny" among the pages. Alla verktyg still lists
   it: that page is every tool the person may open, wherever it stands.
6. **Where it is chosen.** Administration › Anslutna system, the connector's page, Områden, "Verktyg i menyn": a view
   whose switch is on has a selector "Plats för <namn>" with "Under Verktyg" and "Egen flik under sidhuvudet"
   (`apps/web/src/pages/admin/connector.tsx`, Astryx `Selector`, as the column on "Alla" is chosen). The overview's
   "I menyn" marks a moved view "(egen flik)".

**Why.** Oliver Borgström asked on 2026-11-30 for IT services to have an entry of their own under the header, as the
startsidan prototype has, and not only a tab of Personal. In the prototype every module adds its own tabs to that row.
In Clew the row is Clew's own pages, written in code
([D116](D116-start-and-the-row-under-it-are-clews.md) item 4, as D130 item 6 draws it), and a connector's page is
reached through "Verktyg", one press further away and named "Verktyg" until it is open. For a page a role works in
every week, an installation should be able to say so.

*Why the administrator, per view, and not the connector.* The same reasons as D40: which pages matter is the
organisation's call, the place is shown to everyone in the audience on every page, and it is short. No connector takes
it by itself, and Clew's code names no connector.

*Why a second place for a view of the menu, and not a switch of its own.* A thing has one page and one place its name
leads from. With two independent switches a view could be asked into both places or into the row alone, and the page
would have to say what each combination means. One choice with two values has no such cases, and a view that leaves the
menu cannot be left behind in the row.

*Why a cap, and why three.* D116 weighed the tools in the row and left them out "since the row would then grow with
every administrator's choice". The cap answers that: with three more words the row of a manager who is also an
administrator (Start, Att göra, Kalender, Personal, Läget, Samtal, Administration and "Verktyg") still fits the 1280 px
column on one line, and the row wraps below that as it already does (1.4.10). Three is the number the columns on "Alla"
have.

*Why this is not the page builder the vision rules out.* The administrator chooses between two fixed places for a
declared read. They cannot set the order, the word, an icon, a group or a page that is not a connector's view, and the
page itself is drawn from the closed catalogue (D100).

Weighed and left: a page of the row declared by the connector (a connector would take a place on every page of every
installation); a row entry per role (Clew has no per-role settings; the audience and the read's scope already decide
who sees it); letting the placed views stand first in the row (Clew's own places keep theirs, so the row reads the same
in every installation up to Samtal).

**Not built.** A place chosen per role or per unit. An order among the placed views other than the alphabet. A count
on a placed view's word, as Att göra has. A manual pass with a screen reader.

**Replaces.** Nothing. Amends [D40](D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md), where the
administrator could not choose a row's place, and [D116](D116-start-and-the-row-under-it-are-clews.md) item 4 with
[D130](D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md) item 6: the row holds Clew's own
pages and at most three views an administrator placed there.
