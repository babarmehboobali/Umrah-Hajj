#!/usr/bin/env bash
# Stage S1 (receive-only) release check for the experimental SmartPath engine: every given APK/AAB must carry the
# engine build mark 'smartpath-engine-build:on', only the send mark 'smartpath-engine-send:off' (the rm-ie-v1 group
# sidecar is opened, never sent), and libinfoengine.so for arm64-v8a and x86_64 only. S1 is a product decision; this
# script does not enable anything. usage: scripts/check-smartpath-receive-only.sh artifact.apk|artifact.aab ...
set -euo pipefail
[[ $# -gt 0 ]] || { echo 'usage: check-smartpath-receive-only.sh <apk|aab>...' >&2; exit 2; }
status=0
for artifact in "$@"; do
  [[ -f "$artifact" ]] || { echo "SmartPath S1 check: missing $artifact" >&2; status=1; continue; }
  listing="$(unzip -Z1 "$artifact")"
  abis="$({ grep -E '^(base/)?lib/[^/]+/libinfoengine\.so$' <<<"$listing" || true; } | sed -E 's#^(base/)?lib/([^/]+)/libinfoengine\.so$#\2#' | sort -u | paste -sd' ' -)"
  if [[ "$abis" != 'arm64-v8a x86_64' ]]; then
    echo "SmartPath S1 check FAILED: $artifact has libinfoengine.so for '${abis}', expected exactly arm64-v8a and x86_64" >&2; status=1
  fi
  entry="$(grep -E '^(base/)?assets/index\.android\.bundle$' <<<"$listing" | head -n 1 || true)"
  if [[ -z "$entry" ]]; then
    echo "SmartPath S1 check FAILED: $artifact has no embedded JS bundle" >&2; status=1; continue
  fi
  # Only known mark values: Hermes packs string-table entries back to back, so an open [a-z]* tail would read into
  # the next entry (a real flag-off APK gave build:offlash); exact alternatives yield build:off there.
  bundle="$(unzip -p "$artifact" "$entry" | LC_ALL=C grep -aoE 'smartpath-engine-build:(on|off)|smartpath-engine-send:(off|gated|force)' || true)"
  marks="$({ grep '^smartpath-engine-build:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
  if [[ "$marks" != 'smartpath-engine-build:on' ]]; then
    echo "SmartPath S1 check FAILED: $artifact JS bundle mark is '${marks}', expected only smartpath-engine-build:on" >&2; status=1
  fi
  send="$({ grep '^smartpath-engine-send:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
  if [[ "$send" != 'smartpath-engine-send:off' ]]; then
    echo "SmartPath S1 check FAILED: $artifact JS bundle send mark is '${send}', expected only smartpath-engine-send:off" >&2; status=1
  fi
done
[[ $status -eq 0 ]] && echo "SmartPath receive-only (S1) checks passed: $*"
exit $status
