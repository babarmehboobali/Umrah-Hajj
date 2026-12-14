#!/usr/bin/env bash
# Hajj & Umrah Offline Chat — Play screenshot capture (run on the MacBook with the Android emulator).
# Opens each store screen via an expo-router deep link and pulls a 1080x2400 PNG. Hides status-bar
# clutter with Android demo mode. Ads are already hidden if the APK was built with EXPO_PUBLIC_UMRAH_DEMO=1.
#
# Usage:
#   ./capture.sh                 # capture all screens (assumes app already installed + a demo group made)
#   ./capture.sh --thread <id>   # pass the real groupId for shots 1 (group chat)
#
# Requires: adb on PATH, one emulator/device online (adb devices), the 11.4.1 demo/test APK installed.
set -euo pipefail
PKG="com.smartpathapps.umrahoffline"
SCHEME="umrahoffline"
OUT="$(cd "$(dirname "$0")" && pwd)/shots"
THREAD_ID=""
[ "${1:-}" = "--thread" ] && THREAD_ID="${2:-}"
mkdir -p "$OUT"

adb get-state >/dev/null 2>&1 || { echo "No device. Start the emulator and check 'adb devices'."; exit 1; }

echo "== Clean status bar (Android demo mode) =="
adb shell settings put global sysui_demo_allowed 1 || true
adb shell am broadcast -a com.android.systemui.demo -e command enter >/dev/null || true
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0930 >/dev/null || true
adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false >/dev/null || true
adb shell am broadcast -a com.android.systemui.demo -e command network -e wifi hide -e mobile hide >/dev/null || true
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false >/dev/null || true

open_link () { # $1 = path (no leading group), $2 = settle seconds
  adb shell am start -a android.intent.action.VIEW -d "$SCHEME:///$1" "$PKG" >/dev/null 2>&1 || \
  adb shell am start -a android.intent.action.VIEW -d "$SCHEME://$1" "$PKG" >/dev/null 2>&1 || true
  sleep "${2:-3}"
}
grab () { # $1 = index_name
  adb exec-out screencap -p > "$OUT/$1.png"
  echo "  saved $OUT/$1.png  ($(file -b "$OUT/$1.png" | cut -d, -f2 | xargs))"
}

echo "== Capture =="
if [ -n "$THREAD_ID" ]; then open_link "thread?id=$THREAD_ID" 3; grab "01-group-chat-mesh"; else
  echo "  (skip 01 group chat: pass --thread <groupId>; see SCREENSHOT_PLAN.md)"; fi
open_link "chat" 3;             grab "02-group-list"
open_link "sos-lost-card" 3;    grab "03-sos"
open_link "tawaf" 3;            grab "04-tawaf-counter"
open_link "guide" 3;            grab "05-guide"
open_link "requests" 3;         grab "06-bitchat-request"
open_link "linked-networks" 3;  grab "07a-relay-linked-networks"
open_link "radio-diagnostics" 3;grab "07b-maximum-range"
open_link "settings" 3;         grab "08-theme-picker"
echo "  For the splash (08-splash): adb shell am force-stop $PKG; adb shell monkey -p $PKG 1; grab within ~1s."

adb shell am broadcast -a com.android.systemui.demo -e command exit >/dev/null || true
echo "== Done. Review PNGs in $OUT, then upload the 8 chosen shots to Drive 11.4.1/store-assets/ =="
