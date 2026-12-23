#!/bin/bash
# Takes the App Store screenshots from the real app in a booted iOS simulator, and checks the app shell on the way.
# usage: ios-shots.sh <simulator udid> <path to Stardiver.app, Debug build> <out dir>
set -euo pipefail
SIM="$1"; APP="$2"; OUT="$3"; ID=com.smoakleys.stardiver
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
xcrun simctl install "$SIM" "$APP"

# run <script text>: launches the app with that script, prints what it returned
run() {
  local data; data="$(xcrun simctl get_app_container "$SIM" "$ID" data)"
  rm -f "$data/Documents/eval.json"
  SIMCTL_CHILD_SD_EVAL="$1" xcrun simctl launch --terminate-running-process "$SIM" "$ID" >/dev/null
  for _ in $(seq 1 180); do [ -f "$data/Documents/eval.json" ] && break; sleep 1; done
  [ -f "$data/Documents/eval.json" ] || { echo "no answer from the app" >&2; xcrun simctl io "$SIM" screenshot "$OUT/stuck.png" >&2; return 1; }
  cat "$data/Documents/eval.json"
}
check() { echo "$1: $2"; case "$2" in *'"ok":true'*) ;; *) echo "FAILED: $1" >&2; xcrun simctl io "$SIM" screenshot "$OUT/failed.png" >&2; exit 1 ;; esac; }

# 1. the game runs from the bundle, as a release: no developer options, privacy link there, art and WebGL working
check "game in the app" "$(run '
  const t0 = Date.now();
  while (!window.SDUI && Date.now() - t0 < 60000) await new Promise(r => setTimeout(r, 100));
  const up = Date.now() - t0;
  if (!window.SDUI) return JSON.stringify({ ok: false, errors: __errors, scripts: performance.getEntriesByType("resource").map(e => e.name.split("/").pop() + " " + Math.round(e.responseEnd)) });
  await new Promise(r => setTimeout(r, 3000));
  SDUI.openSettings();
  const card = document.querySelector("#modal .card").innerText;
  const art = await fetch("assets/planet_base.png").then(r => r.status);
  const inset = parseFloat(getComputedStyle(document.getElementById("top")).paddingTop), hud = Math.round(document.getElementById("hudL").getBoundingClientRect().top);
  const r = { up, inset, hud, errors: __errors, origin: location.origin, wave: SDUI.state.wave, dev: /DEV/.test(card), privacy: /Privacy/.test(card), spin: !!(window.SDSpin && SDSpin.ok()), art,
    vibrate: navigator.vibrate(10), backup: Object.keys(localStorage).length, w: innerWidth, h: innerHeight };
  r.ok = !r.dev && r.privacy && r.spin && art === 200 && r.vibrate && r.backup > 0 && inset > 40 && hud >= inset && !__errors.length;
  localStorage.setItem("stardiver_backup_probe", "kept");
  await new Promise(r => setTimeout(r, 4000));
  return JSON.stringify(r);')"
sleep 15   # the simulator draws in software: the screen runs seconds behind the script
xcrun simctl io "$SIM" screenshot "$OUT/check-settings.png"

# 2. web storage wiped by the system: the save comes back from the app copy
xcrun simctl terminate "$SIM" "$ID" || true
DATA="$(xcrun simctl get_app_container "$SIM" "$ID" data)"
grep -q stardiver_backup_probe "$DATA/Library/Application Support/save.json" || { echo "FAILED: save copy not written" >&2; exit 1; }
rm -rf "$DATA/Library/WebKit"
check "save restored after a wipe" "$(run '
  const v = localStorage.getItem("stardiver_backup_probe");
  localStorage.removeItem("stardiver_backup_probe");
  return JSON.stringify({ ok: SDNative.restored && v === "kept", restored: SDNative.restored, v });')"

# 3. the screenshots
for scene in battle emp boss upgrades research; do
  run "const SCENE = '$scene';
$(cat "$HERE/scene.js")"
  echo
  sleep 15
  xcrun simctl io "$SIM" screenshot "$OUT/$scene.png"
done
