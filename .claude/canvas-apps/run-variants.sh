#!/bin/sh
# Runs inside the Playwright container: prints the documents, starts Vite on the canvas app, captures each variant.
cd /workspace/.claude/canvas-apps
node make-pdf.mjs || exit 1
node node_modules/vite/bin/vite.js --config vite.config.ts > /tmp/vite.log 2>&1 &
VP=$!
i=0; until wget -q -O /dev/null http://localhost:5199/ 2>/dev/null || curl -sf -o /dev/null http://localhost:5199/; do i=$((i+1)); [ $i -gt 60 ] && { cat /tmp/vite.log; exit 1; }; sleep 0.5; done
R=0
for a in "$@"; do
  v=${a%%:*}; rest=${a#*:}
  V=$v SUFFIX=-$v node capture.mjs "${BOARD:-Utskick}:$rest" || R=1
done
grep -i "error" /tmp/vite.log | head -20
kill $VP
exit $R
