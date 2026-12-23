# Clew vocabulary and entity map

A **work item** is something Clew keeps track of for a person. A **card** presents that work item, and a **proposal** describes a suggested change within the work. Opening a card shows the **work item's detail view**, usually in the **side panel**. Opening it does not create a new work item.

Use this vocabulary in product specifications, design discussions and current documentation, as recorded in [D78](../decisions/D78-work-items-cards-and-proposals-have-distinct-meanings.md). The maps describe product relationships, not database tables. Existing code and API names are mapped below; the [implementation status](status.md) remains the authority for delivered features.

## Work and outcomes

| Term | Meaning | Example |
|---|---|---|
| Work item | Something Clew tracks for a person: work to do, a suggestion, work awaiting others, or information to acknowledge. It can concern several source records and remain relevant after an action. | Arrange this month's development meetings. |
| Proposal | A suggested change prepared for review and approval. Qualify it as a booking proposal or job proposal when the distinction matters. Preparing it does not perform the proposed source write. | Proposed meeting times. |
| Source record | A business object owned by a source system. Clew can reference it and retain selected information without taking ownership of the record. | An invoice, absence report or booked meeting. |
| Action | Something the person can do with the work or its records. Actions can read information, prepare proposals, request approved writes or manage work in Clew. | Open details, approve, reschedule or snooze. |
| Decision | The recorded approval of specific work before source dispatch. | Approval to send the selected invitations. |
| Job | A coordinated set of steps approved together, potentially across systems. A job performs a defined part of the person's work. | Register absence, update time reporting and check payroll. |
| Step | One part of a job: an execute step or a watch step. Each names its own connector. | Mark the affected shift as absence. |
| Execution | The durable record of an attempt to perform an approved source operation, including its progress, recovery and outcome. | Sending the absence report to HR. |
| Watch | Bounded checks through a read capability for an expected result. A watch does not perform the source write it observes. | Check whether payroll has imported the absence. |
| Receipt | Evidence of an execution's outcome, including partial, failed or uncertain results and any supported undo. | HR updated; time reporting failed. |
| Conversation | An exchange with the assistant that can refer to work items and other objects. | Why are these invoices overdue? |

A work item need not contain a proposal or require a source write. An informational notice can be a work item; looking up a phone number can be a live read without creating one. A conversation can discuss several work items, and a work item can be referenced from different conversations.

## From a card to the work

```mermaid
flowchart TD
  Work["Work item"] -->|"presented as"| Card["Card or list row"]
  Card -->|"opens"| Detail["Work item detail"]
  Detail -->|"displayed as"| Pane["Its page, or a pane beside the queue or a conversation"]
  Work -->|"concerns"| Record["Source records"]
  Work -->|"may contain"| Proposal["Proposal"]
  Conversation["Conversation"] -->|"references through context chips"| Work
  Conversation -->|"can prepare or revise"| Proposal
```

The card and list row are presentations of the same work. The detail view is its fuller presentation, drawn the same way on its own page and in the two panes that stand beside something: Att göra's reading pane and the pane beside a conversation ([D126](../decisions/D126-one-page-per-thing-one-astryx-template-per-page-type.md)). Where a pane does not fit, the work item's page takes its place; the work item's identity stays the same.

For example, **arrange 20 development meetings** is one work item shown by one card, containing 20 booking proposals. Approval creates bookings in the calendar source. Clew continues tracking the work while replies arrive; the bookings are source records and the conversation about the plan is a separate concept. See the [calendar obligation decision](../decisions/D30-a-proposal-thread-is-an-obligation-with-four-steps.md) for that flow and its limits.

## From a proposal to an outcome

```mermaid
flowchart TD
  Proposal["Proposal"] -->|"reviewed and approved through"| Decision["Decision"]
  Decision -->|"authorizes a source operation"| Execution["Execution"]
  Decision -->|"can approve steps together as a"| Job["Job"]
  Job -->|"contains"| Step["Step"]
  Step -->|"execute step"| Execution
  Step -->|"watch step"| Watch["Watch"]
  Execution -->|"records outcome as"| Receipt["Receipt"]
  Execution -->|"attempts to change"| Record["Source record"]
  Watch -->|"checks for an expected result in"| System["Source system"]
  System -->|"owns"| Record
```

An ordinary source action does not require a job or a separately stored proposal entity. A job groups approved steps; its execute steps use the same execution and receipt machinery. A receipt can report uncertainty, so its existence alone does not establish success.

Within a job, steps are currently independent and prepared from the same fact. The job API, execution ledger and bounded watches exist. The complete job interface and generic continuation from a confirmed receipt to another reviewed proposal remain planned. A work item spanning successive jobs is a product relationship, not a claim that those stage links already exist in storage. See [working across connectors](../architecture/working-across-connectors.md).

## Interface vocabulary

[Interface spaces and navigation](interface-spaces.md) defines placement and return behavior: a thing has one page, a pane beside the queue or a conversation keeps the chosen thing in view, and a dialog holds one write or one form without replacing the page.

| Term | Meaning |
|---|---|
| Card | A visual presentation of a work item, including its summary and available actions. |
| Row | A compact presentation in a list or table. A work-list row can represent a work item; a row inside a card can represent one of its items. |
| Work item detail | The full presentation opened from a work card or row. It shows the relevant items, proposals, actions, status and outcomes. |
| Page | A navigable destination such as Home, Calendar, a conversation or a tool page. |
| View | A presentation of information. Connector-declared views have the supported forms `table`, `list`, `detail` and `text`. |
| Pane | The end slot beside Att göra's queue (the chosen work item) or beside a conversation (the thing it is about), drawing the same parts as the thing's page; its title is the link to that page. There is no panel over other pages since D126. |
| Dialog | A form or a confirmation over the current page: the action dialog, a module's own form, the person's settings. The one remaining drawer over a page is a unit over Administration › Organisation's tree. |
| Tab | A choice in a tab strip, each a link with its own address: Att göra's piles, a register's views of the same rows (Personal's Medarbetare, lenses, Kompetens, Introduktion och avslut) and a thing's parts (a person's or a unit's Översikt, a tab per source, Ärenden; D126 rules 8 and 9). |
| Context chip | A visible reference attached to a conversation, identifying the work item, record, proposal or other supported object being discussed. |
| Tool (*verktyg*) | Two things, told apart by a qualifier when both are near. A **view in the menu** is a standing entry point to a capability or view, such as the phone book. A **tool of an entrance** is something built and run in Eneo that a person fills in and starts (D175, the tools profile). An operation the assistant can call is a **model tool**, never a plain tool. |
| Area | A grouping of related capabilities and work available to eligible people. It is not the source record itself. |
| Entrance (*ingång*) | A page per profession or task that its department keeps: views for its groups, sections of items that point at what connected systems declare, links, and guidance pages that exist only inside it ([D178](../decisions/D178-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md)). An item stores what it points at; a reader sees only what they may use. See [Audience entrances](../architecture/entrances.md). |
| Object | A generic term for something referenceable in the interface, such as a work item, row, event or proposal. Use its specific name when known. |

Opening a source record directly from a table shows that record's detail view. It need not create a work item. Likewise, the word *view* describes a presentation, while *page* and *pane* describe where the presentation is held.

## The assistant's vocabulary

Decided in [D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) and mostly not built; [the assistant and the catalogue](../architecture/assistant-and-catalogue.md) explains the parts. One meaning per word:

| Term | In the product | Meaning |
|---|---|---|
| Assistant | **Fråga AI** (the button), **Min AI** (the place) | Clew's own assistant, the one a person talks to. Unqualified, "the assistant" is always this one. |
| Specialist | The assistant's name, with its system's mark | An assistant of another system, such as one made in Eneo. Clew's assistant **consults** it, and a person can talk to it in the panel beside a conversation (D128). Say "another system's assistant" or "specialist", never plain "assistant". |
| Catalogue | Not shown as a word | Everything a person may open or start, of the seven kinds an entrance places: `view`, `figure`, `action`, `tool`, `assistant`, `link`, `page`. An entrance sets out a selection; the assistant reaches the same. |
| Model tool | Not shown | An operation the model is handed in a turn. The catalogue is reached through three of them (`clew.find`, `clew.prepare`, `clew.consult`), not one per entry. |
| Prepare | **Starta**, **Granska och …** | What the assistant does to a tool or an action: it fills in the form, and a person starts or decides it. |
| Consult | **Frågade …** in an answer's steps | The assistant sends the person's question to a specialist, on the person's yes, and the answer lands in the same conversation as the specialist's own. |
| Workbench | **Räknebordet** | The connector that computes on a handed file and on long tables, with Clew's own instance of the tool runtime. Not a place a person visits. |
| Working material | **Arbetsmaterial** | What the workbench holds for one conversation: the handed file and the tables kept from long reads. It expires by itself. Not a document store. |
| Reminder (the assistant's) | **Påminnelse** | A text and a time the person asked the assistant to bring back, once or recurring. The person's own data in Clew; when due it is a work item in Att göra under "Påminnelser". Not the reminder on a card ("Påminn mig"), which brings that card back to the bell. |
| Note | **Anteckning** | Something the person asked the assistant to remember, told to the model in every later conversation. The person's own data, removable; the place that lists them will be "Minne". |
| Standing task | **Uppdrag** | Something the assistant does later or again for a person, set off by a time or by a signal from a connection (a new work item of it), and carried out while the person is present. Not a reminder (a text brought at a time), not a job (approved steps across systems) and not a work item (its result becomes one). |
| Activity | **Aktivitet** | What the assistant carried out alone, each with the rule that let it and the way to take it back. A reading of the audit rows, not a second log. |
| Memory | **Minne** | Notes the assistant keeps about a person, which the person can read and remove. |
| Workshop | Not shown | Eneo, where tools, specialists and knowledge are made and run. |

"App" is not used for anything in Clew: Eneo has Apps, MCP has Apps, and an installed program is an app. Name the thing: a tool, a specialist, a view.

## Integration vocabulary

| Term | Meaning |
|---|---|
| Source system | The system that owns business records, source permissions and evidence of source effects. |
| Connector | The integration that maps a source system's API and records to Clew's contract. External connectors are independently deployed HTTP services. |
| Capability | A named operation with input/output schemas, scope and a kind: `read`, `propose` or `execute`. |
| Ref | An identifier resolved through its owning contract for later reads or actions. A ref does not grant access. |
| Scan | A deterministic read that discovers work and returns drafts and occurrence identities. |
| Occurrence | A particular source item and recurring period, scoped to the person, assignment and connector. Its revision identifies material change; one work item can group several occurrences. |
| Fact | A typed business input to job composition, described by a fact kind and attributes. A fact envelope alone does not prove that a source change happened. |
| Follower | A `propose` capability that offers steps for a fact kind. |
| Binding | Administrator configuration allowing a follower to participate for a fact kind and audience. |

A source system owns records. A connector exposes capabilities that read those records, prepare proposals or perform approved operations. Clew renders the results and tracks work, decisions and outcomes. The [connector protocol](connector-protocol.md) defines the wire contract; [working across connectors](../architecture/working-across-connectors.md) explains facts, followers and bindings.

## Identity vocabulary

| Term | Meaning |
|---|---|
| Person | A human in the organisation as Clew holds them: pushed in by the provisioner, able to sign in once a binding exists, deactivated when they leave. A deactivated person's record is kept unchanged until an operator erases it with `scripts/person-erase.ts --person <id> --confirm`, which leaves the row its id, its organisation, its deactivation and its time of creation and nothing personal, when the organisation's own retention rules say so ([D123](../decisions/D123-clew-empties-expired-sign-in-data-itself-and-a-leavers-retention-is-the-organisations-decision.md)); Clew never erases a person by itself. Clew keeps its records about a person by the person's id, which never changes and is never given to anyone else; the user name can change ([D122](../decisions/D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)). The word in code, tables and audit (`auth_person`, `personId`, `person:<id>`). |
| Provisioner | The installation's own process that reads the organisation's source and pushes people and groups to Clew over SCIM (D68). Not a connector. |
| Group | A group as the source pushed it. A key in its external id (`unit:`, `unit-manager:`, `capability:`, `position:`) gives it meaning. The word `protected`, and a key written wrong (a prefix in another case, no unit id or one with space around it, a capability outside the closed list), are refused at the SCIM boundary, and on a group stored with one before then the key gives nobody anything ([D93](../decisions/D93-the-protected-key-is-refused-at-the-scim-boundary.md), [D96](../decisions/D96-a-key-written-wrong-is-refused-at-the-scim-boundary.md)). Such a group, like any other, is plain until an administrator maps it to a capability ([D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)) or names it as an audience. |
| Unit (*enhet*) | A named node in the organisation tree. An administration or department can be a unit at any level. |
| Employment (*anställning*) | A current job on a unit. It says that the person belongs to the unit and, where the directory says so, whom they report to (D147, D149); one is the main one, the one the directory marks or else the first, and its unit is the unit the person acts as (D159). It may carry the directory's own id for it, which stays with it through a change of title, extent, unit or manager and is never given to another employment. Its title, employment type, start date and percentage of full-time hours are optional and describe that job. The profile lists each employment the directory supplies, including several on one unit. |
| Assignment (*placering*) | One person and one unit they belong to or lead, with their role there: `manager` where they lead the unit, `employee` where they belong to it without leading it. A person may hold several. Belonging and leading are stored apart (D149). |
| Manager (*chef*) | A person who leads a unit or whom somebody reports to (D149). Leading a unit is answering for it; being reported to is personnel responsibility for those people. A person may be either without the other, and neither says where they are employed. |
| Position (*befattning*) | What a person is employed as, such as undersköterska or maskinförare: a code and a label from the source, pushed as membership of a `position:<code>` group (D108 item 5). Tied to the person, not to an assignment; a person may hold several. By itself it decides no access; like any provisioned group, an administrator can map it to a capability (D85). Clew builds in no classification of positions. |
| Grant | The derived projection every request and connector reads: the unit the person acts as (where they are employed), whether they are a manager, their assignments (D135), and their capabilities. |
| Binding | The link from an identity provider's subject to a person, written at the first login by the configured claim. A later sign-in whose claim names another person is refused; only an operator moves a binding, with `scripts/identity-rebind.ts`. (Distinct from a follower binding in the integration vocabulary.) |

## Entity vocabulary

[D97](../decisions/D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md) gives *entity* a narrow meaning, narrower than the "entity map" in this page's title. [Entities](../architecture/entities.md) describes the mechanism.

| Term | In the product | Meaning |
|---|---|---|
| Entity | **person**, **enhet** | A person or a unit Clew holds, which a source's rows can be about. The kinds are the closed list `ENTITY_KINDS`, `person` and `unit`. Not an entity in the domain-driven sense. |
| Key | Not shown | How an entity is named on the wire: a person's provisioned user name, compared without regard to case and in NFC, or a unit's id. A read or an action about a person is never asked with Clew's own person id, with one exception: a core capability of Clew's own that declares `person.ids` (`talks.person`, `talks.commitments`, `clew.commitments`, `boarding.person` and `competence.holdings`) may be asked about the caller themself or a report by that id, and is given their user name, or the id for a person provisioned without one ([D117](../decisions/D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)). Inside Clew a person is keyed by that id: in the address (`/people/<id>`), on card rows, in the read a card of Clew's own opens and in started actions ([D122](../decisions/D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)). A user name that arrives from a source is resolved to whoever in the reader's organisation holds it then; a name nobody there holds names nobody. |
| About | Not shown | A capability's declaration of the entity kind its rows concern (`about`). The source says what, never where; Clew places it. |
| Subject | The name as a link | The entity a card row, a search hit or a view record names, by kind and key. Its name then links to the person or unit. Clew keeps a person subject by the person's id, so a later rename or reuse of the user name moves nothing it kept. |
| Lens | A tab of **Personal** | A read about an entity that an administrator offers on the entity's list. Its tab is that source's view of the same people, sorted by need. "Medarbetare" is the list without a lens. |
| Mark | A badge under **Just nu** | A value of a lens with a `warn` or `alert` tone, shown on the entity's row on "Medarbetare". "Just nu" also counts the reader's cards about the person ("1 att agera på", "2 förslag"). |
| Section | On the tab **Översikt**: **Behöver dig**, then each source's title; a tab per source with a row; on the reader's own page **Kompetens** and **Introduktion**; **Ärenden** | One source's part of the opened person or unit, named with its source once ("Clew" for Clew's own domain): its row in short on the overview, its row and fuller read on its own tab (D126 rule 1). "Behöver dig" is the overview's section of the reader's own cards that name the entity, and Ärenden the tab with all of them. The facts in the end panel, **Anställning** (with **Chef**, the manager an employment names, and **Ledet uppåt**, the fold over everyone above that manager, [D155](../decisions/D155-a-persons-page-shows-whom-they-report-to-all-the-way-up.md)), **Kontakt**, **Enhet** and **Leder**, are what the directory pushed about the person and Clew holds ([D114](../decisions/D114-person-profiles-show-employments-and-categorised-phone-numbers.md)), not a source's part: every active person of the organisation who opens the person sees them, each only when the directory sent something for it. |
| Column on "Medarbetare" | A column heading with the source under it | One field of a read about an entity, chosen by an administrator under "Kolumn på Alla" and shown to everyone who has the list. At most three per entity kind. |
| Opened entity | The page's heading, the person's or the unit's name, with its tabs under it and its facts in the end panel (D126 rule 1) | A person or a unit as a page ([D111](../decisions/D111-where-something-opens-is-decided-by-what-it-is.md) rule 3). |

## Naming rules

- Say **person** in code, tables and documentation, **användare** in the Swedish interface (the administrator's word; the page is Användare, D62), and **User** only for the SCIM resource at `/scim/v2`. The person is the human; the account is the binding; the User is the standard's name for the person as pushed.

- Use **work item** for the tracked work in specifications and documentation. Use **card**, **row**, **page** and **pane** for presentation and layout.
- Name the concrete content in the Swedish interface: **Granska fakturor**, **Visa bokningsförslaget**, **Öppna sjukanmälan**. The internal umbrella term does not require a generic label on every screen.
- Use **proposal** for suggested changes awaiting review; qualify booking and job proposals when necessary. Work can remain open after its proposals have been approved.
- Use **conversation** for the exchange with the assistant. Keep **thread** for references to existing implementation names. The place that holds them is **Min AI** in the interface from D176 on ("Samtal" until it is built); one conversation is still a *samtal*, and the address is `/conversations`.
- Reserve **case / ärende** for actual cases from source systems. It is not the generic name for all work in Clew.
- Say **card item** or **source record** when plain *item* would be ambiguous. A card item can represent a record or explanatory content; not every displayed row is a separate work item.

For a design discussion: **Open the work item from its row and review the proposal in the reading pane.**

## Mapping to the current code

These names clarify product language without renaming types, API routes or stored records.

| Product concept | Current implementation |
|---|---|
| Work item and conversation | Both use [`Thread`](../../packages/contracts/src/index.ts), whose `kind` is `pushed` or `question`. `Thread` includes work fields and messages; it is not an exact synonym for either product concept. |
| Booking proposal | [`Proposal`](../../packages/contracts/src/index.ts) is calendar-specific and belongs to a thread. It is not the generic type for every proposal in Clew. |
| Job proposal | [`JobProposal`](../../apps/server/src/modules/jobs/contracts.ts) contains a fact, proposed steps and participating-source status. Immutable server-side storage of reviewed job proposals remains planned. |
| Card item and action | [`ThreadItem` and `ThreadAction`](../../packages/contracts/src/index.ts) describe a card's content and available actions. |
| Decision, job, step, execution and watch | The [execution model](../../apps/server/src/modules/executions/model.ts) records `decisionId`, `Job`, `JobStep`, `Execution` and watch state. A product term does not imply a separate table of the same name. |
| Receipt | [`Receipt`](../../packages/contracts/src/index.ts) is the displayed outcome; connector execution results provide the underlying evidence. |
| Context chip and object | [`Chip` and `ClewObject`](../../packages/contracts/src/index.ts) provide references for conversation context and object selection. |
| Thing's page and pane | [`EntityPage`](../../apps/web/src/components/people/entity-page.tsx) and [`WorkItemPage`, `WorkItem`](../../apps/web/src/components/work/work-item.tsx) in the one [`PageFrame`](../../apps/web/src/components/shell/page-frame.tsx); the address names of the pane beside a conversation, `card` and `open`, remain implementation identifiers ([panel-address.ts](../../apps/web/src/panel-address.ts)). |
| Entity, subject, lens, section and column | [`EntityKind`, `Subject`, `About`, `EntityList`, `EntityDetail`, `EntitySource` and `EntityColumn`](../../packages/contracts/src/index.ts); the use cases in [`modules/entities`](../../apps/server/src/modules/entities/); the index from entity to cards is the table `thread_subject` in [the schema](../../packages/db/src/schema.ts). A capability's lens and column are `lens` and `column` in its stored overrides. |
| Person, group, assignment and grant | [`auth_person`, `auth_group`, `auth_assignment` and `auth_access_grant`](../../packages/db/src/schema.ts); the SCIM resources `User` and `Group` are drawn from them in [`modules/people/domain.ts`](../../apps/server/src/modules/people/domain.ts). A group's name is `label` in Clew and `displayName` on the wire. |

Earlier decisions and reviews retain their historical wording. Read their uses of *card* or *thread* in context, and use this vocabulary when writing new product explanations.
