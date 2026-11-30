# D155 · A person's page shows whom they report to, all the way up

**Status:** provisional (Max Eriksson, product owner, 2026-11-30: the chain in the facts beside the page, chosen from two sketches; built with unit tests and the person page's browser scenarios, and read against a masked copy of a real directory; not read with a screen reader; accepted when the people of a real directory have used it to find who answers for somebody) · **Date:** 2026-11-30 · **Area:** identity, ui

**Decision.** A person's page says whom the person reports to, from their nearest manager to the top of the
organisation, what they lead and how many report to them. Everyone who may open the page reads it.

This changes item 5 of
[D147](D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md), which kept the manager out of a
person's profile. The profile still carries no manager: an employment is shown without its `managerId`. The page reads
the reporting line instead, as Personal and Administration › Organisation read it.

1. **What is read.** `line` on the opened person (`EntityDetail.line`, `ReportingLineSchema`), absent on a unit.
   `above` is whom the person reports to, nearest first. A step is the people the step before reports to, as D147 item
   7 reads the line: the active people the current employments name as manager, without anyone who names the person
   back. Nothing is read from the tree: in a masked copy of a real directory fewer than one in ten of those who lead
   a unit report to whoever leads the unit above it, so the tree would have named the wrong people.
2. **Where it ends.** At a person no employment gives a manager, at a manager who is deactivated, at a person the walk
   has already passed (a chain that comes round, D147 item 4), and after `REPORTING_LINE_MAX` steps, twelve. Nobody
   stands on two steps: a person two paths reach is on the step nearest the person the page is about.
3. **Two managers.** Someone with two employments under two managers has both on the nearest step (D147 item 8), and
   the step above is everyone either of them reports to.
4. **Nobody above.** The page says why in the words Administration › Organisation uses: "Ingen chef angiven", "Chefen
   är avstängd", or "Rapporterar i cirkel med …" with whom (`gap`, `circle`). The organisation's own head is among those
   with no manager given, as D147 already counts them.
5. **What the person leads and who reports to them.** `leads` is the units the person leads
   ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md): `auth_unit_lead`), by name. `reports` is how many
   active people have an employment that names the person, less anyone the person names in turn, which is the count of
   the list Personal gives that person. Only the number is told: who they are is on Personal, for the manager.
6. **Who reads it.** Whoever may open the person's page, which is any active person of the same organisation
   ([D97](D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md): `self`, `managed`, `colleague`). Who
   answers for whom is how a large organisation finds the right person, and a name and a title are what every person's
   page already shows its reader. Nothing of an employment but its title and its manager is read for it, and
   it gives no access: a source is asked about a person by the same rule as before
   ([D117](D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)).
7. **Where a name leads.** A person on the chain is a link to their own page when they have one, which is that a
   source can be asked about them (an active person with a user name, D97); otherwise the name is text. A unit the
   person leads is a link only where the reader may open the unit's page
   ([D117](D117-a-manager-follows-up-the-units-below-and-a-source-is-told-them.md)): one they manage, belong to or
   follow up from above, and always on the reader's own page.
8. **How it is drawn.** Two parts at the end of the facts beside the page, after Anställning, Kontakt and Enhet:
   "Rapporterar till" and "Leder". The chain is an Astryx `List` from the top of the organisation down to the person:
   an avatar (the person's portrait where the directory published one,
   [D153](D153-the-directory-publishes-optional-employee-portraits.md)), the name and under it the title. Under the
   avatar of each row an arrow (`Icon`, `arrowUp`) points up at
   it from the row below, so the eye reads who reports to whom (the product owner, 2026-11-30: it must be plain at a
   glance that this is a hierarchy). Two managers of one step stand under each other with no arrow between them. The
   arrows are hidden from assistive technology, which has the order, the list's name ("högsta chefen först") and the
   words: the people on the nearest step are said to be the nearest manager. The reader's own row says "du". The last
   row is the person the page is about, marked as the current one (`aria-current`). Under the chain stands how many
   report to the person. "Leder" is a list of the units' names. "Chef: Du" under Anställning is gone: the reader who
   is the person's manager finds themself on the chain.

**Why arrows in a list and no drawn tree.** Astryx's `List` has no connector between two rows. A `TreeList` draws
branch lines, but six levels deep it does not fit a panel 340 px wide, each row gets a control to fold a branch that
has one row in it, and someone with two managers is not a tree. A vertical `Divider` under each avatar was tried as a
line: it is faint, and the rows' own padding breaks it before the next avatar. The arrow is an Astryx icon in the
row's own slot, with no custom element and no CSS. The units a person leads were first drawn as tokens in a row and
are a list instead: a unit's name is as long as the directory made it, and a token does not wrap, so a long name ran
past the edge at 320 px.

**Known limits.**

- The line is read on every open, two reads of the employments a step and one of each person named. A chain of
  three steps took about 20 ms against the masked directory.
- A person the page cannot name a title for has the name alone.
- The pane beside a conversation about a person does not draw the chain: it shows the person's sections, not the facts.
- A manual pass with a screen reader has not been made.
