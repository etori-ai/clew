# The canvas renderer for audience entrances

The source of the design canvas "Clew · audience entrances and their tools"
(https://claude.ai/artifact/L8mwr114EDGhYVsR7Tnask). Every board is written with Clew's own components (`@clew/ui`,
which is Astryx) and rendered by a real browser, so the canvas shows what the app can ship. It is not part of the
product: nothing in `apps/`, `packages/` or `connectors/` imports it, and the repository's type check and dependency
check do not read it. Prettier does, so its files are formatted.

The canvas is a proposal. What it draws and why is in
[the reviews](../../docs/reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md).

Since 2026-12-02 a tool is drawn as something built and run in Eneo, which Clew places and draws
([the review](../../docs/reviews/2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md), section 9).
The boards of a tool editor inside Clew were removed with that; they are in this folder's history.

## What is here

| Path | What |
|---|---|
| `app/boards/*.tsx` | One file per board; a board has variants, chosen with `?v=` |
| `app/proto.tsx`, `app/frame.tsx`, `app/branding.ts` | The shell, the page frame and the theme the boards stand in, as the web app has them |
| `app/editor.tsx` | The editing workspace of a page, after Astryx's `editor` page template |
| `app/admin.tsx` | Parts the administration boards share |
| `doc/*.html` | Stand-in documents (a mailing, a contract with invented parties), printed to PDF and shown by Clew's own reader |
| `canvas.json` | Where every board stands on the canvas, and the notes beside them |
| `build.py` | The list of boards, and the step that turns a render into an artboard |
| `assets.json` | The addresses the canvas gave the uploaded font and pictures |
| `app/minai.tsx`, `app/boards/MinAI.tsx`, `MinAISidor.tsx`, `HemAI.tsx`, `IngangAI.tsx`, `AdminAI.tsx` | The screens of a second canvas, "Clew · en hjälpreda, en katalog, två vägar in" (https://claude.ai/artifact/1gxHue9iwq4gBLpdSbB7QC): the assistant as one helper over one catalogue, Min AI as a window of its own ([the review](../../docs/reviews/2026-12-11-one-assistant-one-catalogue-and-a-plan-to-build-it.md)) |
| `helper/` | That canvas's list of boards, its layout and notes, the address of its typeface, and its build step: `python3 .claude/canvas-apps/helper/build.py <folder>` after `render.sh`. Its five concept maps are hand-written artboards and are kept in the canvas only |

## Using it

It runs from the repository's main checkout, mounted at `/workspace` in the devcontainer: the scripts name that path.

```sh
docker exec -w /workspace clew-app-1 sh .claude/canvas-apps/setup.sh
BOARD=Ingang sh .claude/canvas-apps/render.sh medarbetare:1600:1800 mobil:390:1500
python3 .claude/canvas-apps/build.py <folder> .claude/canvas-apps/assets.json
```

- `setup.sh` links the dependencies to the repository's own and fetches one package the repository does not have,
  `react-compiler-runtime` 1.0.0 (MIT). It is a dependency of this renderer only.
- `render.sh` takes `variant:width:height` and writes a picture and a dump of the page to `out/`. A board is named by
  `BOARD`, its file's name.
- `build.py` writes one artboard per entry of its list into `<folder>/project/`, beside a copy of `canvas.json` put
  there by hand. `static-shot.mjs` then checks that an artboard is the picture the render gave.
- A picture inside a board (a PDF page) is uploaded to the canvas as an asset, and its address added to
  `assets.json`. The font is `raleway-latin-wght-normal.woff2` of `@fontsource-variable/raleway`, uploaded once.
- The canvas is published from that folder with its `canvas.json` and the changed artboards.

## What a board may contain

The same as a page of the web app: Clew's and Astryx's components, and no styles of its own. Three things differ, on
purpose. `System.tsx` is a hand-written diagram and not a screen. `editor.tsx` carries the ring and the width that
Astryx's template carries itself. And everything a board shows is invented: the people, the figures, the contract.
