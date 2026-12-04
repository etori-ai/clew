# D155 · A person's page shows whom they report to, all the way up

**Status:** provisional (Max Eriksson, product owner, 2026-11-30: the chain in the facts beside the page, chosen from two sketches; amended by the product owner on 2026-12-02 after reading it on a person with two employments: the manager under the employment that names them, and everyone above the manager folded under them; amended again by the product owner on 2026-12-04 after reading it on a manager of nine units: the line is drawn with the top of the organisation first and a line between its avatars, the count of reports is drawn large and every unit's row is a link with a mark; built with unit tests and the person page's browser scenarios; not read with a screen reader; accepted when the people of a real directory have used it to find who answers for somebody) · **Date:** 2026-11-30 · **Area:** identity, ui

**Decision.** A person's page says whom each of the person's employments reports to: the manager it names, under the
employment, and behind a fold over that manager everyone above them to the top of the organisation. It also says what
the person leads and how many report to them. Everyone who may open the page reads it.

This changes item 5 of
[D147](D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md), which kept the manager out of a
person's profile. The profile still carries no `managerId`: the id is the directory's. An employment of the profile
names the people above it instead, read as Personal and Administration › Organisation read the reporting line.

1. **What is read.** `above` on each employment of the opened person's profile
   (`EntityDetail.profile.employments[].above`). Its first step is the person the employment names as manager, alone;
   each step after it is the people the step before reports to, as D147 item 7 reads the line: the active people the
   current employments name as manager, without anyone who names the person back. An employment that names nobody, a
   deactivated person or somebody who names the person back has no `above`. Nothing is read from the tree: in a masked
   copy of a real directory fewer than one in ten of those who lead a unit report to whoever leads the unit above it,
   so the tree would have named the wrong people.
2. **Where it ends.** At a person no employment gives a manager, at a manager who is deactivated, at a person the walk
   has already passed (a chain that comes round, D147 item 4; the person the page is about is among those passed), and
   after `REPORTING_LINE_MAX` steps, twelve, the manager's own among them. Nobody stands on two steps of one line: a
   person two paths reach is on the step nearest the employment.
3. **Two employments, two lines.** Someone with two employments under two managers (D147 item 8) has each manager
   under the employment that names them, with that manager's own line above them. The lines are never laid together:
   a part-time firefighter who is also an IT strategist reports up through two organisations, and a reader must see
   which manager answers for which employment. Two employments under one manager each say so. A manager who has two
   managers of their own has both on the step above them.
4. **Nobody above.** Where no employment has anybody above it, the page says why in the words Administration ›
   Organisation uses: "Ingen chef angiven", "Chefen är avstängd", or "Rapporterar i cirkel med …" with whom
   (`EntityDetail.line.gap`, `circle`). The organisation's own head is among those with no manager given, as D147
   already counts them. An employment without a manager says nothing of it while another employment of the person has
   one: the person reports to somebody.
5. **What the person leads and who reports to them.** `leads` of `EntityDetail.line` is the units the person leads
   ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md): `auth_unit_lead`), by name. `reports` is how many
   active people have an employment that names the person, less anyone the person names in turn, which is the count of
   the list Personal gives that person. Only the number is told: who they are is on Personal, for the manager.
6. **Who reads it.** Whoever may open the person's page, which is any active person of the same organisation
   ([D97](D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md): `self`, `managed`, `colleague`). Who
   answers for whom is how a large organisation finds the right person, and a name and a title are what every person's
   page already shows its reader. Nothing of an employment but its title and its manager is read for it, and
   it gives no access: a source is asked about a person by the same rule as before
   ([D117](D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)).
7. **Where a name leads.** A person on a line is a link to their own page when they have one, which is that a
   source can be asked about them (an active person with a user name, D97); otherwise the name is text. A unit the
   person leads, and the person's own unit under Enhet, is always a link: to the unit's own page where the reader may open it
   ([D117](D117-a-manager-follows-up-the-units-below-and-a-source-is-told-them.md)): one they manage, belong to or
   follow up from above, and always on the reader's own page; and otherwise to the unit's place in Organisation
   (`/organisation?unit=<id>`,
   [D158](D158-the-head-of-a-reporting-line-is-no-gap-and-a-unit-card-says-who-leads-it-and-where-they-are-employed.md)),
   which every reader may open. Nothing more of a unit is shown to anybody by this: the link leads only where the
   reader could already go.
8. **How it is drawn.** Under Anställning, the first part of the facts beside the page. Each employment is a block:
   its own facts, then "Rapporterar till" with the line as an organisation is drawn, whoever is reported to above
   whoever reports. Two employments are parted by a divider. First stands a button, named for what a press does
   ("Visa 3 chefer ovanför", then "Dölj 3 chefer ovanför"): an Astryx `Button` over Astryx's `useCollapsible`, which
   says whether it is open. Opened, everyone above the manager is a list between the button and the manager, the
   highest first. Then the manager the employment names as a row,
   an avatar (the person's portrait where the directory published one,
   [D153](D153-the-directory-publishes-optional-employee-portraits.md)), the name and under it the title, with the
   badge "Närmaste chef" where anybody stands above them. Last the person the page is about, their initials in a ring
   of dashes where the others have a filled avatar, the name with no link and "Den här sidan" under it, so that the
   direction has an end to be read from. A line runs from under the avatar of each row but the last down to the row that reports to it, so
   the eye reads who reports to whom (the product owner, 2026-11-30: it must be plain at a glance that this is a
   hierarchy). Two people of one step stand under each other with no line between them. The line is hidden from
   assistive technology, which has the order and the lists' names ("Chefer ovanför …, högsta först", "Närmaste chef,
   och under …"). The reader's own row says "du", which is what "Chef: Du" under Anställning said before. Why nobody
   is above (item 4) stands after the employments. "Leder", the last part of the facts, has how many units at the end
   of its heading ("9 enheter"), then how many report to the person, the number in bold beside an icon on a soft round
   plate and the rest of the sentence under it ("personer rapporterar till …"), then the units as a list, each row a link with the unit's
   mark, its name and the arrow that says it leads somewhere (item 7); somebody people report to who leads no unit
   has the figure alone. The person's own unit under Enhet is drawn as one such row, so that a unit looks the same in
   both places and is seen to lead somewhere. The name is the link and the row around it is Astryx's enlarged target
   for it (`ListItem`'s `interactiveRef`, as the rows of Att göra and Nyheter are): a press on the mark, the arrow or
   the row's own inset follows the link. The rows were first given `href`, where with a mouse only the label is the
   link while the whole row shows the hand, which read as a fault (product owner, 2026-12-04). There is no part "Rapporterar till": it is a label under an employment.

**Why the line reads from the top (2026-12-04).** With the nearest first, the fold opened downward under the manager
and each arrow pointed down at the next row. Read on a manager's page it said the opposite of what it meant: the rows
grew downward, so the person seemed to report downward. An organisation is drawn with its top at the top, and the line
now is too. What the amendment of 2026-12-02 was for still holds: closed, the manager is the first person a reader
sees, and the top of the organisation is one press away. The person of the page is a row after all, the last: without
it the line had no end to read the direction from. The fold was Astryx's `Collapsible`, whose trigger is a line of
supporting text with a chevron; on the page it was hard to see that anything could be opened, so it is a bordered
button. On the same page the units a person leads were names in a column with nothing to say what they were and, for
most readers, nowhere to lead, and "191 personer rapporterar till …" was a line of supporting text under nine of
them, easily missed: the count is the larger fact for a manager, so it stands first, in a box of its own with the number in bold, and a unit
leads to the place every reader has for it.

**Why the manager first and the rest folded (2026-12-02).** The record first drew the whole chain as one list in a
part of its own, from the top of the organisation down to the person. Read on a real page it had two faults. The
answer to the question a reader most often has, who this person's manager is, stood last, under rows that are the same
on nearly every page of an administration and grow with the organisation's depth. And for anyone with two employments
it said something false: two lines of different lengths were laid step by step into one list, in which the head of a
federation stood on a step under the municipality's director and no row said which manager belonged to which
employment. The fact is an employment's (D147: an employment names the person it reports to), so it stands on the
employment. The rest of the line is one press away and never mixed with another employment's.

**Why a line between rows and no drawn tree.** Astryx's `List` has no connector between two rows. A `TreeList` draws
branch lines, but six levels deep it does not fit a panel 340 px wide, each row gets a control to fold a branch that
has one row in it, and someone with two managers is not a tree. A `Stepper` has a connector, but it says progress
through steps, to a screen reader too. A vertical `Divider` under each avatar in a `List`'s row was tried first: it was
faint, and the rows' own padding broke it before the next avatar, so the record of 2026-11-30 drew arrows instead. The
rows of a line are now stacks (`HStack as="li"` in a `VStack as="ul"`, Astryx's layout with the list's own elements)
and not a `List`'s, so nothing breaks the line, and the divider is the strong variant: Astryx components only, with no
custom element and no CSS. An avatar's colour is the theme's for every avatar and Astryx has no prop for it, so the
nearest manager is told from the people above by the badge, never by a colour of their own; a smaller avatar for the
people above was tried and read as uneven, so every avatar of a line is one size. The page's own
person is no `Avatar` for the same reason: their initials stand in a `Card` of the theme's variant `line-end`, a ring
of dashes, and the icon beside the count on one of the variant `mark`, a round plate in the blue tint with no edge
(the tinted `blue` card has a 2 px edge for the focus news, which beside a figure was too hard a contrast). Both are
the theme's documented extension of a component's variants, typed in `theme-variants.ts`. With a line
per employment there is no fork left to draw. "Rapporterar till" has its label above the value, where the other facts
of an employment have theirs beside it: a row with an avatar, a name and a title needs the panel's whole width. The
units a person leads were first drawn as tokens in a row and are a list instead: a unit's name is as long as the
directory made it, and a token does not wrap, so a long name ran past the edge at 320 px. How many report to the
person is a muted `Card`, not a `KeyFigure`: a key figure's tile has its label in
small capitals over the number and no place for a mark, and here the sentence under the number is what reads best.
The number is the large text type in bold (17 px). It was first the key figure's display type (30 px, 800), which
in a column this narrow, beside a small icon and over one line of text, read as shouting (product owner,
2026-12-04): the box, the mark and its place first already make the count hard to miss.

**Known limits.**

- The lines are read on every open: for each manager the person has, two reads of the employments a step and one of
  each person named. A person with two managers whose lines meet reads the shared steps twice.
- A person the page cannot name a title for has the name alone.
- An employment on a unit since removed that says nothing else of the job is kept in the profile for the manager it
  names, and is then called "Anställning".
- Which of a manager's own employments the person reports to is not a fact the directory sends, and is not guessed:
  the step above a manager is everyone any of their employments names.
- Whether the fold is open is not kept: it is closed on every open of the page.
- The pane beside a conversation about a person does not draw the lines: it shows the person's sections, not the facts.
- A manual pass with a screen reader has not been made.
