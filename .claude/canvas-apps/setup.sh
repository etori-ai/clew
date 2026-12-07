#!/bin/sh
# Links the renderer's dependencies to the repository's own, so nothing is installed twice, and fetches the one package
# the repository does not have: react-compiler-runtime 1.0.0 (MIT, from the React repository), which compiled Astryx
# code imports. Run in the devcontainer from the repository root: sh .claude/canvas-apps/setup.sh
set -e
cd "$(dirname "$0")"
mkdir -p node_modules out app/public assets
cd node_modules
for p in @astryxdesign @fontsource-variable @heroicons @stylexjs react react-dom; do ln -sfn "../../../packages/ui/node_modules/$p" "$p"; done
for p in @clew @vitejs vite; do ln -sfn "../../../apps/web/node_modules/$p" "$p"; done
if [ ! -d react-compiler-runtime ]; then
  npm pack react-compiler-runtime@1.0.0 --silent
  mkdir react-compiler-runtime
  tar -xzf react-compiler-runtime-1.0.0.tgz -C react-compiler-runtime --strip-components=1
  rm react-compiler-runtime-1.0.0.tgz
fi
echo "renderer dependencies linked"
