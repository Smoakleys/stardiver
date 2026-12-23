#!/bin/sh
# Xcode build phase: puts the game from the repo root into the app as www/, so the app always ships what the repo has.
# The app version differs in one way: developer options are off.
set -eu
SRC="$SRCROOT/.."
OUT="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/www"
rm -rf "$OUT"
mkdir -p "$OUT"
cp "$SRC"/index.html "$SRC"/*.js "$OUT/"
cp -R "$SRC/assets" "$OUT/assets"
if [ -f "$OUT/dev.js" ]; then
  sed -i '' 's/var ENABLED = true;/var ENABLED = false;/' "$OUT/dev.js"
  grep -q 'var ENABLED = false;' "$OUT/dev.js" || { echo "error: could not switch off the developer options in dev.js"; exit 1; }
fi
