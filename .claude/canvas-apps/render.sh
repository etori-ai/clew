#!/bin/sh
# Host side: captures variants of a board in the Playwright container against the main checkout.
# Usage: sh .claude/canvas-apps/render.sh variant:w:h ...   (env BOARD, default Utskick)
cd "$(dirname "$0")/../.."
sh scripts/compose.sh --profile a11y run --rm --no-deps -e BOARD="${BOARD:-Utskick}" a11y sh .claude/canvas-apps/run-variants.sh "$@" 2>&1 | grep -v "Container\|Network\|Volume\|Creat\|orphan"
