#!/bin/sh
# Przypina workspace w Paseo: scripts/paseo-pin.mjs uruchomiony Node'em wbudowanym w aplikację Paseo.
# Użycie: scripts/paseo-pin.sh <workspaceId> [--key <klucz>]
set -eu
R=/Applications/Paseo.app/Contents/Resources
H="$R/../Frameworks/Paseo Helper (Plugin).app/Contents/MacOS/Paseo Helper (Plugin)"
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec env ELECTRON_RUN_AS_NODE=1 PASEO_NODE_ENV=production "$H" --disable-warning=DEP0040 \
    "$R/app.asar.unpacked/dist/daemon/node-entrypoint-runner.js" node-script "$DIR/paseo-pin.mjs" "$@"
