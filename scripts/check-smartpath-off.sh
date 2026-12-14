#!/usr/bin/env bash
# Fails unless every given APK/AAB was built with the experimental SmartPath engine OFF: no libinfoengine.so and a
# JS bundle carrying only the 'smartpath-engine-build:off' mark and only the 'smartpath-engine-send:off' send mark
# (src/config/featureFlags.ts; the rm-ie-v1 group sidecar is never sent from a shipped build). This is the backstop
# for every way the build-time flag can leak in (shell, Expo .env files in any syntax, sourced env files, a stale
# Gradle bundle). usage: scripts/check-smartpath-off.sh artifact.apk|artifact.aab ...
# The internet bridge must be in release mode too: only the 'smartpath-bridge:off' mark (src/config/bridge.ts; no
# 'smartpath-bridge:device-qa'), and none of the QA cleartext permission (plugins/withQaBridgeCleartext.js): no
# android:networkSecurityConfig in the manifest and no smartpath_qa_bridge resource (checked with aapt2 on APKs).
set -euo pipefail
[[ $# -gt 0 ]] || { echo 'usage: check-smartpath-off.sh <apk|aab>...' >&2; exit 2; }
status=0
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
aapt2="$(find "$sdk/build-tools" -type f -name aapt2 2>/dev/null | sort -r | head -n 1 || true)"
for artifact in "$@"; do
  [[ -f "$artifact" ]] || { echo "SmartPath check: missing $artifact" >&2; status=1; continue; }
  listing="$(unzip -Z1 "$artifact")"
  if grep -q 'libinfoengine\.so$' <<<"$listing"; then
    echo "SmartPath check FAILED: $artifact contains libinfoengine.so" >&2; status=1
  fi
  entry="$(grep -E '^(base/)?assets/index\.android\.bundle$' <<<"$listing" | head -n 1 || true)"
  if [[ -z "$entry" ]]; then
    echo "SmartPath check FAILED: $artifact has no embedded JS bundle" >&2; status=1; continue
  fi
  # Only known mark values: Hermes packs string-table entries back to back, so an open [a-z]* tail would read into
  # the next entry (a real flag-off APK gave build:offlash); exact alternatives yield build:off there.
  bundle="$(unzip -p "$artifact" "$entry" | LC_ALL=C grep -aoE 'smartpath-engine-build:(on|off)|smartpath-engine-send:(off|gated|force)|smartpath-bridge:(off|device-qa)' || true)"
  marks="$({ grep '^smartpath-engine-build:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
  if [[ "$marks" != 'smartpath-engine-build:off' ]]; then
    echo "SmartPath check FAILED: $artifact JS bundle mark is '${marks}', expected only smartpath-engine-build:off" >&2; status=1
  fi
  send="$({ grep '^smartpath-engine-send:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
  if [[ "$send" != 'smartpath-engine-send:off' ]]; then
    echo "SmartPath check FAILED: $artifact JS bundle send mark is '${send}', expected only smartpath-engine-send:off" >&2; status=1
  fi
  bridge="$({ grep '^smartpath-bridge:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
  if [[ "$bridge" != 'smartpath-bridge:off' ]]; then
    echo "SmartPath check FAILED: $artifact JS bundle bridge mark is '${bridge}', expected only smartpath-bridge:off" >&2; status=1
  fi
  if grep -q 'smartpath_qa_bridge' <<<"$listing"; then
    echo "SmartPath check FAILED: $artifact contains a QA bridge network security file" >&2; status=1
  fi
  if [[ "$artifact" == *.apk ]]; then
    if [[ -z "$aapt2" ]]; then
      echo "SmartPath check FAILED: aapt2 not found under $sdk/build-tools (needed to check the manifest)" >&2; status=1
    else
      manifest="$("$aapt2" dump xmltree --file AndroidManifest.xml "$artifact")"
      if grep -q 'networkSecurityConfig' <<<"$manifest"; then
        echo "SmartPath check FAILED: $artifact manifest has android:networkSecurityConfig (QA cleartext)" >&2; status=1
      fi
      resources="$("$aapt2" dump resources "$artifact")"
      if grep -q 'smartpath_qa_bridge' <<<"$resources"; then
        echo "SmartPath check FAILED: $artifact has a smartpath_qa_bridge resource (QA cleartext)" >&2; status=1
      fi
    fi
  else
    proto="$(unzip -p "$artifact" base/manifest/AndroidManifest.xml | LC_ALL=C grep -aoE 'networkSecurityConfig' || true)"
    if [[ -n "$proto" ]]; then
      echo "SmartPath check FAILED: $artifact manifest has android:networkSecurityConfig (QA cleartext)" >&2; status=1
    fi
  fi
done
[[ $status -eq 0 ]] && echo "SmartPath engine off, bridge off, no QA cleartext in: $*"
exit $status
