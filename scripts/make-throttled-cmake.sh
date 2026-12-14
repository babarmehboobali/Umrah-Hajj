#!/usr/bin/env bash
# Creates a copy of the Android SDK cmake whose ninja is capped at NINJA_JOBS parallel jobs (default 2).
# Skia translation units peak at ~2 GB RAM each; unthrottled ninja OOM-kills Gradle on 16 GB machines.
# Usage: scripts/make-throttled-cmake.sh [/out/dir]  then  export THROTTLED_CMAKE_DIR=/out/dir NINJA_JOBS=2
set -euo pipefail
SDK="${ANDROID_HOME:-$HOME/android-sdk}"; SRC="$SDK/cmake/3.22.1"; OUT="${1:-$PWD/../cmake-throttled}"
[[ -x "$SRC/bin/ninja" ]] || { echo "need $SRC (sdkmanager 'cmake;3.22.1')" >&2; exit 2; }
rm -rf "$OUT"; cp -a "$SRC" "$OUT"; mv "$OUT/bin/ninja" "$OUT/bin/ninja.real"
cat > "$OUT/bin/ninja" <<'W'
#!/bin/sh
exec "$(dirname "$0")/ninja.real" -j${NINJA_JOBS:-2} "$@"
W
chmod +x "$OUT/bin/ninja"; echo "THROTTLED_CMAKE_DIR=$OUT"
