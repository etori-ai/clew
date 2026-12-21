# D169 · A company may have a theme and a logo of its own

**Status:** provisional (Oliver Borgström, 2026-12-17, who asked for different themes depending on where in the tree a person is placed, set at the root, and chose a theme per company over one on any unit; the rest is this build's choice; built the same day on synthetic data; accepted once an installation with several companies has given one of them a look of its own and its people have worked in it) · **Date:** 2026-12-17 · **Area:** ui

**Decision.** A company, a unit of the organisation's tree with none above it
([D99](D99-units-form-a-tree-pushed-over-scim-and-a-manager-works-with-their-direct-reports.md) item 1), may have a theme
and a header logo of its own beside the installation's
([D98](D98-the-installations-theme-and-logo-are-saved-in-clew-by-an-administrator.md)). Everyone placed under it has
them.

1. **What a company has.** A theme, a logo, both or neither. Each it lacks is the installation's. The name is the
   installation's alone, since it names the installation where no person is known. D98's rules for a theme file, its
   contrast and a logo hold unchanged.
2. **Whose look a person has.** That of the root above the unit they act as, which is the unit of their main employment
   ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md),
   [D159](D159-an-employment-carries-the-directorys-id-and-its-mark-on-the-main-one.md)). Somebody employed in two
   companies has one look. The tree is walked when the page is loaded and nothing is copied to the person, so a move in
   the directory is a move of the look.
3. **Reading it.** `GET /api/appearance/mine` answers the look of whoever asks: without a live session the
   installation's, never a refusal, and it is not kept by any cache. For a signed-in person the answer carries
   `personal`, true when something in it is a company's. A personal answer includes the same `sessionKey` and
   `policyVersion` as the session read. `GET /api/appearance` stays the installation's, public and
   readable by any origin. So the sign-in page and the header embedded on another site
   ([D88](D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)) are the installation's.
   A company's logo is served without a session, at an address that carries the company's unit id, for as long as its
   record holds one. A header connector's logo still wins over both.
4. **The browser** keeps two copies for a visit's first frame. The installation's look is kept in the browser and may
   be drawn for anyone. A company's look says where the last person works, so it is kept for the tab it was read in
   alone: it goes when the tab or the browser is closed, when the session ends in that tab, and when the sign-in page
   is read. The tab uses a company's copy or a new personal answer only after the session read confirms both
   identifiers. The sign-in page at `/login` always reads the public appearance. A browser-wide flag records that
   the last person had a company theme or logo. It holds neither. While the flag is set, a tab with no copy of its
   own waits up to 1.5 seconds before drawing the page. A late answer can still update it. A signed-in person
   receiving the installation's look clears the flag. When a person's access changes the look is read again.
5. **Changing it.** On Administration › Utseende, where a choice "Gäller för" names the whole installation and each
   company of the administrator's organisation, with the choice in the address (`company=<unitId>`). It is drawn where
   the directory has several companies, as Organisation's picker is, and for a single company while it still has
   something of its own, so that can be given back. A company the address names and the directory does not hold is
   dropped from the address after a successful read. If the list fails, the address stays and the administrator can
   retry without being offered changes to the whole installation. The capability is the same, `admin.appearance`,
   with the step-up, and the audit actions are D98's with the subject `unit:<unitId>:appearance`.
6. **Storage.** A row of `installation_appearance` for each company, named `unit:<unitId>`; no migration. The row stays
   when the unit is removed or placed under another. Nobody's pages are drawn from it, and the page does not offer it,
   unless the unit is a root: a reorganisation that comes back finds the look as it was. Its logo's address answers
   meanwhile (item 3).
7. **The development directory** has a second root, Energibolaget, with nine people, and `ebba.jakobsson` signs in under
   it.

**Known limits.**

- A browser shows the installation's look for a moment the first time somebody of a company with its own signs in
  there; after that it waits for the answer instead.
- The command line (`scripts/appearance-set.ts`) sets the installation's look only.
- Nobody but the holder of `admin.appearance` changes a company's look: there is no capability for one company.
- The row of a company that is gone is not removed by anything, and a logo in it is still served at its address.

**Why.** A municipality and its companies share an installation and have graphic profiles of their own. The root is
where that difference lies, it is the level Organisation already calls a company, and everyone can tell which one they
are in.

**Alternatives.** A theme on any unit, the nearest above a person deciding: it would let two administrations of one
municipality differ, and was offered and not chosen; it needs a picker over the whole tree and makes it hard to see why
somebody has the look they have. A file or an environment variable that maps units to themes: a second source for what
D98 moved into the product. A theme pushed by the directory with the unit: a look is not master data, and the directory
could not check its contrast.

**Amends.** D98: "one record for the whole installation" and item 7's read of `GET /api/appearance` by the web app.
