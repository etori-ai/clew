# SCIM school walkthrough

Run the commands in order on an empty test installation with a provisioner token. [Get the test address and token](scim-sign-in-and-hosting.md#the-hosting-team-address-token-and-environments).

## The school directory

A school administration with three units under the municipality and three people. Replace the ids and names with your own; everything else in the examples stays as it is.

| Unit id | Name | Unit above |
|---|---|---|
| `100` | Kommunen | none: the root |
| `110` | Utbildning | `100` |
| `111` | Centralskolan | `110` |
| `112` | Skolbiblioteket | `110` |

| Person id | Account name | Name | Employed on | Leads | Reports to |
|---|---|---|---|---|---|
| `e-1001` | `anna.berg` | Anna Berg | `110` Utbildning | `110` Utbildning | nobody |
| `e-1002` | `omar.ali` | Omar Ali | `111` Centralskolan | `111` Centralskolan | Anna |
| `e-1003` | `lena.holm` | Lena Holm | `111` Centralskolan | nobody | Omar |

Anna is also the one who administers Clew.

The three columns are three facts, and each is sent in its own place: the unit of a person's employment says where they belong, a membership of the unit's manager group says that they lead it, and the manager an employment names says whom they report to.

## Try it by hand first

Run these Bash blocks in order, in one shell, from the root of a checkout of the repository with Bun, Python 3 and curl (7.76 or newer).

- **Start a shell of its own first**, with `bash`. The first block sets it to stop at the first error, which closes the shell: in your login shell that would close the terminal.
- **Use an empty test installation.** To reproduce the printed results, start each run on a fresh test installation or one the hosting team has restored to its empty state. The script creates the fixed group `capability:admin.users` and the checker counts the whole installation. A second run against the existing records encounters duplicate keys.
- **Export two variables:** `CLEW`, the SCIM address ending in `/scim/v2`, and `CLEW_PROVISIONER_TOKEN`, the token, from the secret store.

The commands create the complete school example. If a create response is lost, find the resource by its source id before continuing.

**Verify the token.** The `scim` command shows HTTP errors. The `id_of` command requires exactly one result and returns the ID Clew assigned.

```bash
set -euo pipefail
: "${CLEW:?Export the SCIM base URL ending in /scim/v2}"
: "${CLEW_PROVISIONER_TOKEN:?Supply the test token through your secret store}"
export CLEW CLEW_PROVISIONER_TOKEN
scim() {
  curl --silent --show-error --fail-with-body \
    -H "Authorization: Bearer $CLEW_PROVISIONER_TOKEN" \
    -H 'Content-Type: application/scim+json' "$@"
}
id_of() {
  scim -G "$CLEW/$1" --data-urlencode "filter=externalId eq \"$2\"" |
    python3 -c 'import json,sys; [resource] = json.load(sys.stdin)["Resources"]; print(resource["id"])'
}
scim "$CLEW/ServiceProviderConfig" >/dev/null
```

**Create all four units, three people, and who leads what.** A child's `parent` holds its parent's **external group key**. Each person is sent with an employment, which names its unit by the **unit id** and places the person there: no unit group gets a member. The employment names its manager by the **Clew user ID** of a person created before. Membership values are **Clew user IDs** too.

```bash
bun - <<'TS'
import { scimClient } from './scripts/provisioner/client';
const client = scimClient(process.env.CLEW, process.env.CLEW_PROVISIONER_TOKEN);
const core = 'urn:ietf:params:scim:schemas:core:2.0:';
const unit = 'urn:clew:params:scim:schemas:extension:unit:2.0:Group';
const employment = 'urn:clew:params:scim:schemas:extension:employment:2.0:User';

async function create(path, data) {
  const { status, body } = await client.request('POST', path, data);
  if (status !== 201 || !body.id) throw new Error('Expected a created SCIM resource');
  return body.id;
}
function group(key, label, members = [], parent) {
  return create('/Groups', {
    schemas: parent ? [core + 'Group', unit] : [core + 'Group'],
    externalId: key, displayName: label, members: members.map(value => ({ value })),
    ...(parent && { [unit]: { parent } }),
  });
}
function person(externalId, userName, displayName, unitId, title, phone, managerId) {
  return create('/Users', { schemas: [core + 'User', employment], externalId, userName, displayName,
    emails: [{ type: 'work', value: userName + '@example.org' }],
    phoneNumbers: [{ type: 'work', value: phone }],
    [employment]: { employments: [{ unitId, title, ...(managerId && { managerId }) }] }, active: true });
}

await group('unit:100', 'Kommunen');
await group('unit:110', 'Utbildning', [], 'unit:100');
await group('unit:111', 'Centralskolan', [], 'unit:110');
await group('unit:112', 'Skolbiblioteket', [], 'unit:110');
const anna = await person('e-1001', 'anna.berg', 'Anna Berg', '110', 'Skolchef', '070-174 06 01');
const omar = await person('e-1002', 'omar.ali', 'Omar Ali', '111', 'Rektor', '070-174 06 02', anna);
await person('e-1003', 'lena.holm', 'Lena Holm', '111', 'Lärare', '070-174 06 03', omar);
await group('unit-manager:110', 'Chefer Utbildning', [anna]);
await group('unit-manager:111', 'Chefer Centralskolan', [omar]);
await group('capability:admin.users', 'Clew-administratörer', [anna]);
TS
```

**Check the result.** The first line of the checker names your installation. This command omits that variable line so that the output can be compared exactly.

```bash
bun scripts/provisioner-check.ts "$CLEW" --roots 1 | sed '1d'
```

```text
  ok   Without a token the endpoint answers 401 with the SCIM error resource.
  ok   The token is accepted. PATCH yes, filter yes (at most 200 rows a page), bulk no, sort no, ETags no.
  ok   3 users: 3 active, 0 deactivated.
  ok   7 groups: 4 unit, 2 unit-manager, 1 capability, 0 position, 0 plain (0 without an externalId).
  ok   Every active user is in a unit.
  ok   3 of 3 active users have a title.
  ok   Phone numbers on 3 of 3 active users, employments on 3.
  ok   2 of 3 active users on a unit report to a manager their employment names. One reports to nobody, with no manager named, only a deactivated one, or one who names them back: anna.berg.
  ok   2 managers: 2 lead a unit.
  ok   The units form a tree: 1 root, 3 levels deep.
  warn 1 unit or unit-manager group has no members: unit:112.

No failures, 1 warning(s).
```

The library is deliberately empty. In Personal, the page in Clew where a manager sees their staff, Anna sees Omar and Omar sees Lena, because each employment names its manager: `managerId` is the `id` Clew returned when the manager was created, so a manager is created before the people who report to them. Clew reads none of this from the tree. An employment that names no manager gives the person none, and two managers of one unit each see only the people whose employments name them. When a manager leaves or somebody acts for them, send the employments of the people concerned again with the new manager. Verify the three parent links and those staff lists against the source. The checker can count a tree whose people report to the wrong managers.

## Move an employee and deactivate a leaver

In the same Bash session, move Lena to the library, then move the library under Centralskolan. Her employment is what places her, so one request on her own user moves her: her employment sent with the library's unit id. It still names Omar as her manager. Before Omar is deactivated her employment is sent once more with Anna as her manager: Clew does not pass the reporting line on by itself. A unit move changes only the fully qualified parent path. Read the unit and Lena back to verify the parent and where she is employed. A full group `PUT` replaces its members, and a unit `PUT` without its extension makes it a root and clears its identifiers.

```bash
library=$(id_of Groups unit:112)
lena=$(id_of Users e-1003)
omar=$(id_of Users e-1002)
anna=$(id_of Users e-1001)
extension=urn:clew:params:scim:schemas:extension:unit:2.0:Group
employment=urn:clew:params:scim:schemas:extension:employment:2.0:User
patch() {
  scim -X PATCH "$CLEW/$1" --data "{\"schemas\":[\"urn:ietf:params:scim:api:messages:2.0:PatchOp\"],\"Operations\":[$2]}" >/dev/null
}
patch "Users/$lena" "{\"op\":\"replace\",\"path\":\"$employment:employments\",\"value\":[{\"unitId\":\"112\",\"title\":\"Bibliotekarie\",\"managerId\":\"$omar\"}]}"
patch "Groups/$library" "{\"op\":\"replace\",\"path\":\"$extension:parent\",\"value\":\"unit:111\"}"
scim "$CLEW/Groups/$library" | python3 -c '
import json, sys
assert json.load(sys.stdin)[sys.argv[1]]["parent"] == "unit:111"
print("Library moved under Centralskolan.")
' "$extension"
scim "$CLEW/Users/$lena" | python3 -c '
import json, sys
[job] = json.load(sys.stdin)[sys.argv[1]]["employments"]
assert job["unitId"] == "112"
print("Lena is employed on the library.")
' "$employment"
patch "Users/$lena" "{\"op\":\"replace\",\"path\":\"$employment:employments\",\"value\":[{\"unitId\":\"112\",\"title\":\"Bibliotekarie\",\"managerId\":\"$anna\"}]}"
patch "Users/$omar" '{"op":"replace","path":"active","value":false}'
scim "$CLEW/Users/$omar" | python3 -c 'import json,sys; assert json.load(sys.stdin)["active"] is False; print("Omar deactivated.")'
```

```text
Library moved under Centralskolan.
Lena is employed on the library.
Omar deactivated.
```
