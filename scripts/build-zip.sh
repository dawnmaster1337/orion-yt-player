#!/usr/bin/env bash
# Builds dist/ytao-orion-v<version>-violentmonkey.zip for Violentmonkey's Settings > Backup > Import.
# Layout matches Violentmonkey's own backup: <name>.user.js + a "violentmonkey" JSON file
# (checked against src/options/views/tab-settings/vm-import.vue in violentmonkey/violentmonkey).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/src/youtube-audio-only-orion.user.js"
VER="$(grep -m1 '@version' "$SRC" | awk '{print $3}')"
TMP="$(mktemp -d)"
cp "$SRC" "$TMP/youtube-audio-only-orion.user.js"
cp "$ROOT/scripts/violentmonkey.json" "$TMP/violentmonkey"
mkdir -p "$ROOT/dist"
OUT="$ROOT/dist/ytao-orion-v$VER-violentmonkey.zip"
rm -f "$OUT"
(cd "$TMP" && zip -X -q "$OUT" youtube-audio-only-orion.user.js violentmonkey)
rm -rf "$TMP"
echo "$OUT"
