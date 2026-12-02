# SCIM objects and delivery order

Your municipality’s provisioner sends people, with their employments, as SCIM `User` resources, and units, who leads them and permissions as `Group` resources. Before your first delivery, obtain the test installation’s HTTPS base URL ending in `/scim/v2` and its provisioner token. Send the token in `Authorization: Bearer <token>` and request bodies as `Content-Type: application/scim+json`. Paths below are relative to that base. [Transport and authentication](writing-a-provisioner.md#transport)

Review [Clew's SCIM profile and compatibility rules](writing-a-provisioner.md#scim-profile-and-compatibility) before configuring a client. User `DELETE` leaves the resource readable, and a deactivating `PATCH` can succeed while leaving an invalid attribute unchanged. Both differ from RFC 7644.

## What you send for what your source knows

The example on this page is a municipality with one department. Anna Berg is employed on Utbildning and leads it. Lena Holm is employed there as a teacher and reports to Anna.

| Your source says | You send | Step |
|---|---|---|
| A unit, its name and the unit above it | A group with the key `unit:<id>`, the name and its `parent` | 1 |
| What another system knows the unit by, such as the code its costs are booked on | `identifiers` on that group | 1 |
| A person | A user | 2 |
| The person is employed on a unit | An entry in the user's `employments` with that `unitId`. It places the person on the unit. | 2 |
| Who leads the unit | Membership of `unit-manager:<id>` | 3 |
| Whom the person reports to | `managerId` on the employment | 4 |
| The person works on a unit they are not employed on | Membership of `unit:<id>` | 5 |
| Who administers Clew | Membership of `capability:admin.users` | 5 |

Three facts about a person are kept apart, and Clew works none of them out from another or from the tree ([D149](../decisions/D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)): where they **belong** (their employments), which units they **lead** (the manager groups) and whom they **report to** (the manager each employment names). A person may lead a unit they are not employed on, and report to somebody who leads another unit.

## 1. Send units from root to leaf

Each Clew installation serves one organisation. The provisioner token identifies that organisation for every request. Within it, give each unit its own permanent source ID. Keep that ID when the unit is renamed or moved. Change its parent link when it moves.

Send a `POST /Groups` for each unit, including empty units. Create the root first:

```json
{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:Group"],
  "externalId": "unit:100",
  "displayName": "Kommunen"
}
```

Then send a second `POST /Groups` for Utbildning. Its unit extension identifies the parent by the complete external key `unit:100`. The same extension carries what other systems know the unit by, here the code its costs are booked on. [Group keys and unit schema](writing-a-provisioner.md#groups)

```json
{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:Group", "urn:clew:params:scim:schemas:extension:unit:2.0:Group"],
  "externalId": "unit:110",
  "displayName": "Utbildning",
  "urn:clew:params:scim:schemas:extension:unit:2.0:Group": {
    "parent": "unit:100",
    "identifiers": [{ "type": "ansvar", "value": "11000000" }]
  }
}
```

`identifiers` is optional. `type` is your source's own word for the kind of identifier, and Clew hands a unit's entries to a connected system that asks for that type. [Unit identifiers](writing-a-provisioner.md#the-organisation-tree)

## 2. Send people with their employments

Give each person a permanent source ID (`externalId`). Keep it through account renames, transfers and returns, and never reassign it to someone else. Send it in `POST /Users` with the unique account name (`userName`), the person’s name and an email address approved for publication to colleagues. Send the source's current `active` value explicitly. Clew defaults it to `true` on creation and full replacement. The account name must match the configured ID token claim at first sign-in. [User fields and accepted name formats](writing-a-provisioner.md#users)

Send one entry per current employment. Mark the main one with `"primary": true`, or send it first:

```json
{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User", "urn:clew:params:scim:schemas:extension:employment:2.0:User"],
  "externalId": "e-1001",
  "userName": "anna.berg",
  "displayName": "Anna Berg",
  "emails": [{ "type": "work", "value": "anna.berg@example.org" }],
  "active": true,
  "urn:clew:params:scim:schemas:extension:employment:2.0:User": {
    "employments": [{ "unitId": "110", "title": "Skolchef" }]
  }
}
```

- **The employment places Anna on Utbildning.** She belongs to the unit of each current employment, and no group membership is needed for that. With it she can sign in.
- **`unitId` is the unit's bare ID**, `110` and not `unit:110`. The unit is sent before an employment names it.
- **One employment is the main one**: the one marked `primary`, or the first where none is marked. Its unit is the one the person acts as when they have several. They still belong to the unit of each employment and lead every unit whose manager group they are in. What an administrator has opened to a unit by name, such as a connected system, reaches everyone who belongs to the unit or leads it, so moving the mark does not change what the person reaches.
- **An employment may carry the source's own ID for it** as `externalId`. Send it only if the ID is permanent: the same when the employment's title, extent, unit or manager changes, and never reassigned to another employment, also after this one has ended. Begin to send IDs with the person's complete list, not by adding entries. Two employments of one person that otherwise say the same are then kept as two. [The main employment and the ID](writing-a-provisioner.md#current-employments)
- **An employment may carry more**: employment type, start date and percentage of full-time hours. [Current employments](writing-a-provisioner.md#current-employments)

Create Lena Holm with the same request format, using `e-1003`, `lena.holm`, `Lena Holm`, `lena.holm@example.org` and the title `Lärare`. Keep the `id` from each successful create response: Clew's ID for the person, which the next steps use. If the response is lost, look up the resource by `externalId` before retrying. The optional profile fields include [phone numbers](writing-a-provisioner.md#phone-numbers) and a title for a source that has no employments.

A directory that publishes employee portraits can include an optional thumbnail in the user's `photos` list. The operator must configure the image origin. People without a portrait keep their initials. [Photo format, replacement and withdrawal](writing-a-provisioner.md#profile-photos)

## 3. Say who leads each unit

That Anna leads a unit is a membership of `unit-manager:<unitId>`. If your HR system marks her with `isManager: true`, resolve which unit she leads in your provisioner. A flag, a title or the SCIM Enterprise User `manager` field on a user makes nobody a manager.

Create the manager group with `POST /Groups` after creating `unit:110` and Anna. Substitute Anna’s returned user ID below.

```json
{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:Group"],
  "externalId": "unit-manager:110",
  "displayName": "Chefer för Utbildning",
  "members": [{ "value": "<Anna's Clew user ID>" }]
}
```

Send one such membership per unit she leads, whether or not she is employed on it. It lets her read what is about the unit and follow it up. It does not say where she belongs, and it does not say who reports to her.

## 4. Say who each person reports to

Send the manager on each of the person's employments, as `managerId`: the Clew ID of the manager's user. If your HR system records a manager against each employment, send that. For Lena to report to Anna, send this body to `PATCH /Users/<Lena's Clew user ID>`:

```json
{
  "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [
    {
      "op": "replace",
      "path": "urn:clew:params:scim:schemas:extension:employment:2.0:User:employments",
      "value": [{ "unitId": "110", "title": "Lärare", "managerId": "<Anna's Clew user ID>" }]
    }
  ]
}
```

The manager must be a user Clew already holds. Either create the people in an order where each manager comes before the people who report to them and send `managerId` in the `POST`, or create everybody first and send the employments again with their managers, as here. The list is sent whole: include every current employment of the person.

Clew reads the reporting line from this and from nothing else ([D147](../decisions/D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md)). A person whose employments name no manager has none. Two managers of one unit each see only the people whose employments name them. A deactivated manager is nobody's manager, so when a manager leaves, send the employments of the people who reported to them again with the new manager. Leave `managerId` out where your source names nobody, where it names the person themselves, as some sources do for the head of the organisation, and where the manager is not a user you have sent: Clew refuses an employment that names the person themselves or a user it does not hold. [Reporting-line rules](writing-a-provisioner.md#current-employments)

A person is a manager in Clew when they lead a unit or when somebody reports to them. Somebody people report to who leads no unit has their people in Personal and answers for no unit.

## 5. Send other placements, positions and permissions

The first administrator is a member of the group `capability:admin.users`. Create it with `POST /Groups`, with Anna in it:

```json
{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:Group"],
  "externalId": "capability:admin.users",
  "displayName": "Clew-administratörer",
  "members": [{ "value": "<Anna's Clew user ID>" }]
}
```

To add a person to a group that exists, send a membership update. It targets the **group's Clew ID**, and each `members[].value` contains the **person's Clew ID**. To make Lena an administrator too, send this body to `PATCH /Groups/<Clew ID of capability:admin.users>`:

```json
{
  "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [
    { "op": "add", "path": "members", "value": [{ "value": "<Lena's Clew user ID>" }] }
  ]
}
```

The same two requests serve every other group:

| To say that a person… | Send |
|---|---|
| Belongs to unit 110 | An employment with `unitId` `110`. Without an employment there, such as a posting to another unit or a source that has no employments: membership of `unit:110`. |
| Leads unit 110 | Membership of `unit-manager:110` |
| Reports to Anna | `managerId` on their employment. No group says it. |
| May administer users | Membership of `capability:admin.users`. Give the first administrator this as well as an employment. |
| Holds a position, such as undersköterska | Membership of `position:<code>`, a group with the position's name, sent for every position the source lists ([D108](../decisions/D108-competence-is-an-owned-domain-one-holding-typed-against-a-catalogue.md) item 5). A position by itself decides no access. |
| Is in another directory group, such as `ad:larare` | Membership of that group. It means nothing until a Clew administrator maps it to a capability or names it as a connected system's audience. |

When the person who leads a unit changes, add the incoming manager and remove the outgoing manager’s membership when their responsibility ends. Adding the successor alone leaves both responsible for the unit. An active person needs a unit to sign in: one they are employed on, one whose `unit:` group they are in, or one they lead. [Group semantics and reserved keys](writing-a-provisioner.md#groups)

## The directory team: a provisioner

The directory team owns [ongoing directory operations](scim-directory-operations.md#the-directory-team-a-provisioner): source mapping, ordered change delivery and the daily comparison. Name the writer responsible for reactivating a returning person; it must obtain confirmation from the other owners of that person's memberships before restoring access. Follow the [return-to-work procedure](writing-a-provisioner.md#reactivating-a-returning-person).

## Test the delivery

[Run the school walkthrough](scim-school-walkthrough.md) on an empty test installation. It creates four units and three people, checks who belongs where, who leads what and who reports to whom, then moves an employee and deactivates a leaver. Before enabling production sign-in, verify that the tree matches the source, a manager sees the expected employees in Personal, and the test administrator can open Användare. Send subsequent changes when they take effect and compare the full source with Clew at least once a day.

| Next task | Guide |
|---|---|
| Map optional fields or look up a response code | [SCIM protocol reference](writing-a-provisioner.md) |
| Send a change, reconcile the directory or recover from a rejected request | [Directory operations](scim-directory-operations.md) |
| Set up sign-in, hosting and tokens | [Sign-in and hosting](scim-sign-in-and-hosting.md) |
