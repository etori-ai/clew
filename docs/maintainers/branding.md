# Installation branding

For the administrator of an installation. Connector authors declare semantic views and do not control the theme.

## Name, theme and logo

An installation's name, its colours and its header logo are saved in Clew, on **Administration › Utseende**, by a person with
the grant capability `admin.appearance` ([D98](../decisions/D98-the-installations-theme-and-logo-are-saved-in-clew-by-an-administrator.md)).
A save applies at once, to every page and every person, the sign-in page included. Nothing is configured in the
build or the environment, and nothing needs a restart. An installation nobody has configured is called Clew and is
Astryx Neutral with no logo ([D46](../decisions/D46-astryx-neutral-is-the-default-theme.md)). The web image carries
no logo and no name of any organisation.

Give the capability the way every capability is given ([D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)):
a provisioned group with the external id `capability:admin.appearance`, or a mapping from one of the catalogue's own
groups on Administration › Användare.

### The name

**Installationens namn** is what the installation is called where a person reads it: every tab's title, the sign-in
page's heading, what the browser says when Clew cannot be reached, Clew's own header band when no connector gives
the header ([D88](../decisions/D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)),
the sentences that say where something is or is not kept and who sent a talk's invitation. It is one line of at most
60 characters, trimmed and in Unicode's composed form, with nothing invisible, nothing that turns the text's
direction, no character that cannot be drawn, at most two marks on one letter and at least one letter or digit
(`checkSiteName`); a name that breaks one of these is refused at the field with what is wrong, and the command line
refuses it the same way. **Återställ till Clew** goes back to the default. The model is never given the name: it
does not need it, and `admin.appearance` must not reach every assistant's instructions (D98 item 11). Clew's own name stays where the product, not the installation, is meant: the source label
`Clew` on what Clew itself stores, the protocol pages and the documentation.

### The theme file

A theme is one file in the [Design Tokens format](https://www.designtokens.org/tr/2025.10/format/)
(`.tokens.json`). Clew reads two groups, `light.color` and `dark.color`. A token's name is one of Astryx's semantic
colour tokens without the `--color-` prefix, and a token set in one appearance is set in the other too. Any other
group is the file's own and may be referenced:

```json
{
  "$description": "Exempelkommunen",
  "palette": {
    "$type": "color",
    "grey": { "$value": "#1b1b1b" },
    "pale-grey": { "$value": "#f1f1f1" }
  },
  "light": {
    "color": {
      "$type": "color",
      "accent": { "$value": "{palette.grey}" },
      "on-accent": { "$value": "#ffffff" }
    }
  },
  "dark": {
    "color": {
      "$type": "color",
      "accent": { "$value": "{palette.pale-grey}" },
      "on-accent": { "$value": "#000000" }
    }
  }
}
```

- `$description` at the top is the theme's name, shown on the page and written to the audit row.
- A value is six-digit hex, a reference to another colour token in the file, or a DTCG colour object in `srgb`
  without transparency. A token needs `$type: "color"`, its own or its group's.
- The colours a file may set are the closed list `THEME_COLOR_TOKENS` in
  [`packages/contracts/src/theme-file.ts`](../../packages/contracts/src/theme-file.ts), published with the file's
  shape as [`docs/protocol/theme-file.schema.json`](../protocol/theme-file.schema.json). Typography, sizes, motion and
  the colours that carry a warning or an error are Clew's own and are not in it.
- The file is at most 64 kB.

**Hämta mall för temafil** on the page downloads a valid file to start from: Clew's own base colours for the roles
the contrast check reads, less the two status icons, which then follow the text colours the file sets, and less
Neutral's translucent dark tints, which a file cannot carry (`THEME_TEMPLATE`). Once a theme is saved the same button
downloads that theme.
[`themes/sundsvall/theme.tokens.json`](../../themes/sundsvall/theme.tokens.json) is a complete example with a palette, and [`themes/clew/`](../../themes/clew/) is Clew's own look, chosen on the canvas of [D126](../decisions/D126-one-page-per-thing-one-astryx-template-per-page-type.md) item 11: ink indigo as the accent on a cool paper ground, with the ball of thread as its logo. An installation nobody has configured stays Astryx Neutral (D46); Clew's look is applied like any other example.

### What is refused

A file is refused whole, with every problem listed, when it names a colour that cannot be set, sets a colour in one
appearance only, holds a value that is not an opaque sRGB colour, or would make a theme whose text cannot be read.
In both appearances, text must reach 4.5:1, and the accent, which is also the focus ring, the icons, the status marks
and a progress bar's fill on its track must reach 3:1, on every ground they are drawn on. The primary and secondary
words, a link (`text-accent`), the secondary icon and the accent are held on the page, a surface, a card, a popover
(the ground of the composer and the menus) and the muted ground (a muted card, a striped row, and in Kalender the week
numbers, the lanes outside office hours under the now line, and a full day's "+N"); the success and information words
and the other icons on the first four. A fill or a tint carries its own words: `on-accent` on `accent`, `on-info` on
`info`, `on-success` on `success`, `text-blue` on `background-blue`, `text-green` on `background-green`,
`on-info-muted` on `info-muted` (a notice, a proposal in Kalender), `on-success-muted` on `success-muted`, and
`text-primary` on `accent-muted` (a selected item's label). Neutral's dark tints are translucent, so the base's is laid
over the surface before it is measured. The pairs are listed in `THEME_CONTRAST_PAIRS`.
Existing installations keep their saved badge backgrounds. Clew uses readable black or white text wherever a
previously saved pair fails. A colour the file leaves alone is the base theme's, except a status icon (`icon-info`,
`icon-success`): Astryx draws it in its status's text colour until it is set, so a file that sets `text-info` is
checked for the information icon too, and a refusal names the text colour once, not the icon the file never set. The page checks before it lets you save and shows the
theme in both appearances; the server checks again. The check covers the listed pairs, not every component state:
look at the pages, in both appearances, after a new theme is saved.

### Two colours instead of a file

**Två färger** takes a strong colour and a pale one and makes the same kind of theme: the strong colour is the
accent on light ground and the pale one on dark, with black and white text. The result goes through the same check
and can be downloaded as a file afterwards.

### The logo

A PNG or an SVG of at most 256 kB, with the name a screen reader reads in its place, and optionally a variant for
dark ground. Use the original file from the organisation's graphic profile. Both the app and the embedded header
choose the logo for the colour of the bar. On a dark bar, a logo with only a light-ground variant gets a light plate.
An SVG is read as XML and held to what a drawing needs: shapes, text, groups, gradients, clips, masks, filters and
styles, with references only inside the file and embedded PNG or JPEG images. Anything else is refused: script, event
attributes, embedded foreign content, animation, links, a document type, a reference out of the file, and a stylesheet
that escapes a character or imports another. A drawing tool's own metadata, such as Inkscape's, is kept. Clew serves
the logo from its own origin.

The header shows the active header connector's logo when it supplies one. The connector supplies its mark for dark
ground. A pale band gives that mark a dark plate. The installation's own logo
appears when the connector has none, and always on the sign-in page.
([D88](../decisions/D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md))

The logo keeps its proportions at the header row's height
([D37](../decisions/D37-header-logo-is-installation-branding.md), [D39](../decisions/D39-compact-header-profile-and-reminders.md)).
The account row › Inställningar offers light and dark mode, saved as a local display preference.

### A company of its own look

Where the directory has several companies, units with none above them, **Gäller för** at the top of the page chooses
whose look is changed: the whole installation's, or one company's
([D169](../decisions/D169-a-company-may-have-a-theme-and-a-logo-of-its-own.md)). A company may have a theme, a logo or
both, and has the installation's for what it lacks; **Använd installationens tema** and **Använd installationens
logotyp** give one back. The name is always the installation's. A person has the look of the company their main
employment is in, from the next page they load. The sign-in page and a header embedded on another site are always
the installation's, and a header connector's logo goes before a company's too. A browser keeps a company's look only
in the tab it was read in. The tab checks the session and its access version before showing the copy or a new personal
answer. A company link whose list could not be read offers **Försök igen** before the administrator can edit.

### From the command line

Where the database is reachable (inside the app container), the same changes without a browser:

```sh
bun scripts/appearance-set.ts themes/clew        # the theme and logo an example folder names (or themes/sundsvall)
bun scripts/appearance-set.ts --reset            # called Clew, Astryx Neutral, no logo
bun scripts/appearance-set.ts --show             # what is saved now
```

A folder holds an `appearance.json` that names the installation, a theme file and a logo ([`themes/README.md`](../../themes/README.md)).
The file and the images meet the same checks as an upload, a refused theme file is listed with its problems, and each
change writes its audit row with `bootstrap:appearance` as the actor. This is how a new installation can be given
its appearance before anyone has signed in, and how a developer tries the Sundsvall example in one step.

### Over HTTP

`GET /api/appearance` is public and answers the installation's name, saved theme and logo address.
`GET /api/appearance/mine` answers the same with the signed-in person's company's theme and logo where it has them, and
`personal` saying whether it has. A personal response includes the `sessionKey` and `policyVersion` from
`GET /api/auth/session`. The sign-in page at `/login` always reads the public appearance. The changes are
`PUT /api/admin/appearance/name` with `{ "name" }`, `DELETE /api/admin/appearance/name`,
`PUT /api/admin/appearance/theme` with `{ "file": <the theme file> }`, `DELETE /api/admin/appearance/theme`,
`PUT /api/admin/appearance/logo` with `{ "alt", "light": { "mediaType", "data" }, "dark" }` (images in base64) and
`DELETE /api/admin/appearance/logo`, each as a signed-in administrator. Every change writes an audit row
(`appearance.name.set`, `appearance.name.cleared`, `appearance.theme.set`, `appearance.theme.cleared`,
`appearance.logo.set`, `appearance.logo.cleared`).

`GET /api/admin/appearance/companies` lists the companies and what each has of its own. Under
`/api/admin/appearance/companies/<unitId>` the same `theme` and `logo` are changed for one company, and `theme-file`
downloads the theme its people have. The audit rows are the same actions with the subject `unit:<unitId>:appearance`.
In both admin and logo paths, prefix a unit id of `.` or `..` or one starting with `~` with a single `~` before URL
encoding it (`companyAppearanceSegment`). The page's `company` query parameter uses the original id.

## Where it lives

| What | Where |
|---|---|
| The file format, the token list, the contrast pairs, the schema, the name's check | `packages/contracts/src/theme-file.ts` |
| Storage, permission, audit, the logo's rules | `apps/server/src/modules/appearance/` |
| The public and the administration routes | `apps/server/src/routes/appearance.ts`, `routes/appearance-admin.ts` |
| From saved colours to an Astryx theme, and the header's band | `packages/ui/src/theme.ts`, `branding.ts` |
| Reading the appearance in the browser | `apps/web/src/branding.ts` |
| The page | `apps/web/src/pages/admin/appearance.tsx` |
| The command line | `scripts/appearance-set.ts` |
| Example appearances, and the example logos that are not Clew's to license | `themes/` |

## Tests

`tests/unit/theme-file.test.ts` holds the format, the contrast rules, the base table against Astryx and the
Sundsvall example; `tests/unit/appearance-admin.test.ts` the use cases and their audit rows;
`tests/unit/appearance-admin-routes.test.ts` the administration's routes behind the session guard (capability, CSRF,
step-up, the body and its Swedish refusals); `tests/appearance-store-contract.ts` runs on the memory adapter and on Postgres (`bun run test:db`);
`tests/a11y/admin-appearance.spec.ts` the page. The browser suite's theme and logo are answers of its mocked API, so
one build serves every profile. To run the header and theme checks on another saved appearance:

```sh
CLEW_A11Y_BRAND_PROFILE=custom sh scripts/a11y.sh branding.spec.ts
```

The fixture names are `sundsvall` (the example theme file and the dragon from `themes/sundsvall/`), `neutral` and `custom`
(`tests/a11y/branding-fixtures.ts`). Reports are kept in `playwright-report/<profile>` and artifacts in
`test-results/<profile>`.

Against a running development stack, `scripts/appearance-check.ts` signs in through Keycloak as the synthetic
administrator and as an employee and runs the routes end to end on real sessions: the public read, the refusals (no
session, no CSRF token, no `admin.appearance`), a name, a theme file and a logo saved, read back and refused, and the audit
rows. It puts the earlier appearance back when it ends:

```sh
docker exec -e BFF_URL=http://127.0.0.1:3000 -w /workspace clew-app-1 bun scripts/appearance-check.ts
```

The shared navigation places the reminder bell beside the logo and product name. The account is the
rail's last row, with an account icon and the person's full session name. Reminders reuse active thread
reminders and link to their cards; start/calendar shortcuts are always available. Read/unread rules
and additional notification kinds remain open. The account row expands to Inställningar, which shows
identity/unit and controls appearance, and Logga ut, which uses the existing session flow. Administration expands in the same rail; see [the navigation decision](../decisions/D45-administration-keeps-the-rail.md).
