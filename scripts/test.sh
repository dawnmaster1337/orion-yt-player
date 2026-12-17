#!/usr/bin/env bash
# Full regression suite. Run from anywhere: scripts/test.sh [path/to/script.user.js]
#   jsdom harnesses (fast, no browser)  +  Playwright checks in real Chromium at iPhone 16/17 Pro size.
# Env: PW_CHANNEL=chrome to use installed Google Chrome; SKIP_BROWSER=1 to run jsdom only.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
S="$(realpath "${1:-$ROOT/src/youtube-audio-only-orion.user.js}")"
J="$ROOT/tests/jsdom"
fail=0

node --check "$S" || { echo "syntax error"; exit 1; }
[ -d "$J/node_modules" ] || (cd "$J" && npm ci --silent)

run() { # label, then command
  local label="$1"; shift
  local out; out="$(cd "$J" && "$@" 2>&1)"; local rc=$?
  local summary; summary="$(grep -E '^== ' <<<"$out" | tail -1)"
  if [ $rc -ne 0 ] || grep -q '  FAIL' <<<"$out" || [ -z "$summary" ]; then
    echo "FAIL  $label  $summary"; grep '  FAIL' <<<"$out" | head -20; fail=1
  else
    echo "ok    $label  $summary"
  fi
}

echo "== jsdom harnesses"
run "core (page realm)"                 node harness.js "$S" page
run "core (content realm)"              node harness.js "$S" content
run "core, Shorts filter off"           env YTAO_SETTINGS='{"noShorts":false}' node harness.js "$S" page
run "ads/quality/SB defaults"           node harness2.js "$S" '{}' page
run "audio quality saver (content)"     node harness2.js "$S" '{"audioQuality":"saver"}' content
run "SponsorBlock sponsors-only"        node harness2.js "$S" '{"sponsorBlock":"sponsors"}' page
run "Shorts + grid (mobile)"            node harness3.js "$S" '{}' https://m.youtube.com/ mobile
run "Shorts + grid (desktop)"           node harness3.js "$S" '{}' https://www.youtube.com/ desktop
run "description (mobile)"              node harness4.js "$S" desc-mobile
run "description (desktop)"             node harness4.js "$S" desc-desktop
run "pill"                              node harness4.js "$S" pill
run "panel"                             node harness5.js "$S" panel
run "video quality cap"                 node harness5.js "$S" cap
run "members-only hidden"               node harness6.js "$S" members
run "members-only off"                  node harness6.js "$S" members-off
run "exact dates (feed)"                node harness6.js "$S" dates-feed
run "exact dates (watch)"               node harness6.js "$S" dates-watch
run "SponsorBlock on <audio>"           node harness7.js "$S" sb-audio
run "exact dates field mask"            node harness7.js "$S" dates-fieldmask
run "unsafe video id"                   node harness7.js "$S" unsafe-vid
run "exact dates skip titles"           node harness7.js "$S" dates-title
run "no date lookup: mixes, undated"    node harness7.js "$S" dates-skip
run "locked: track change stalls"      node harness8.js "$S" lock-stall
run "locked: track change ok"          node harness8.js "$S" lock-ok
run "locked: previews ignored"         node harness8.js "$S" lock-quiet
run "muted autoplay unmuted"           node harness8.js "$S" autoplay-sound
run "muted autoplay paused by browser"  node harness8.js "$S" autoplay-paused
run "muted autoplay, auto-unmute off"   node harness8.js "$S" autoplay-off
run "no autoplay on page load"          node harness8.js "$S" autoplay-stop
run "car/lock-screen start, next tracks" node harness8.js "$S" autoplay-car
run "muted autoplay while locked"     node harness8.js "$S" autoplay-locked-muted
run "locked: new element, play() refused" node harness8.js "$S" lock-newel
run "gap bridge (experimental)"        node harness8.js "$S" bridge
run "gap bridge off by default"        node harness8.js "$S" bridge-off
echo "-- feed filter cost (informational):"; (cd "$J" && node perf.js "$S" 2>&1 | tail -3)

if [ "${SKIP_BROWSER:-}" != "1" ]; then
  echo "== browser (Playwright)"
  python3 "$ROOT/tests/browser/check.py" "$S" || fail=1
fi

[ $fail -eq 0 ] && echo "ALL GREEN" || { echo "SOMETHING FAILED"; exit 1; }
