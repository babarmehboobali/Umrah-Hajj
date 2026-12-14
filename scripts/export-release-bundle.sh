#!/usr/bin/env bash
# ISL fix r5: local release export of the JS bundle and its assets (no Gradle, no signing), checked by the
# post-bundle content check (an EARLY WARNING since ISL fix r6: the release gate is release-verifier/rv). Usage:
#   scripts/export-release-bundle.sh <android|ios> <output-dir> [entry-file]
# - the content-channel pre-bundle check runs first (early, best-effort layer);
# - Metro runs with a FRESH TMPDIR and --reset-cache (a stale transform cache once produced a partial bundle), and the
#   module count is printed (a complete export of index.js is about 3660 modules and includes the app/ screens);
# - scripts/postBundleContentGate.js then checks the bundle and every asset in a fresh node process (no NODE_OPTIONS,
#   no preload). The script fails when the export fails, when the output is missing, or when the gate fails.
# MINIFY=true minifies (the default false matches the review exports; terser has failed here with a BigInt error).
set -euo pipefail
PLATFORM="${1:?usage: export-release-bundle.sh android|ios <output-dir> [entry-file]}"
OUT="${2:?usage: export-release-bundle.sh android|ios <output-dir> [entry-file]}"
ENTRY="${3:-index.js}"
[[ "$PLATFORM" == android || "$PLATFORM" == ios ]] || { echo "platform must be android or ios" >&2; exit 2; }
[[ "$OUT" == /* ]] || OUT="$PWD/$OUT"
cd "$(dirname "$0")/.."
if [[ "$PLATFORM" == android ]]; then BUNDLE=index.android.bundle; else BUNDLE=main.jsbundle; fi
rm -rf "$OUT"; mkdir -p "$OUT/assets"
node scripts/checkContentChannel.js --pre-bundle . || { echo "content channel pre-bundle check failed" >&2; exit 2; }
FRESH_TMP="$(mktemp -d "${TMPDIR:-/tmp}/release-export.XXXXXX")"
set +e
TMPDIR="$FRESH_TMP" CI=1 EXPO_NO_TELEMETRY=1 node node_modules/expo/bin/cli export:embed --platform "$PLATFORM" --dev false \
  --minify "${MINIFY:-false}" --entry-file "$ENTRY" --bundle-output "$OUT/$BUNDLE" --assets-dest "$OUT/assets" --reset-cache \
  > "$OUT/export.log" 2>&1
status=$?
set -e
rm -rf "$FRESH_TMP"
modules="$(grep -oE '\(([0-9]+) modules\)' "$OUT/export.log" | tail -n 1 || true)"
echo "metro export exit=$status modules=${modules:-unknown} (log: $OUT/export.log)"
[[ $status -eq 0 ]] || { echo "metro export failed" >&2; exit 2; }
# The gate gets the bundle file and the assets directory, and finds and reads them itself (fail closed when missing).
env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js "$OUT/$BUNDLE" "$OUT/assets"
