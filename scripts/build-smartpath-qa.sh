#!/usr/bin/env bash
# Local QA APK with the experimental SmartPath engine enabled (EXPO_PUBLIC_SMARTPATH_ENGINE=1). Debug signing,
# arm64-v8a, no production credentials, no publishing. Run in a fresh worktree whose android/ came from
# `expo prebuild`. The JS bundle is always rebuilt, because Gradle does not track the flag and would otherwise
# reuse a bundle built without it (or the reverse).
# Hajj is at rm-ie-v1 stage H1 (receive-only): it opens `_ie` and advertises `ief`, and it has no send path. There is
# no send option here: EXPO_PUBLIC_SMARTPATH_ENGINE_SEND is refused, and the bundle must carry only the send mark
# 'smartpath-engine-send:off' (which also catches the variable coming from an Expo .env file).
# Optional QA internet bridge (src/config/bridge.ts): EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa together with an origin-only
# http(s) EXPO_PUBLIC_SMARTPATH_BRIDGE_URL (scheme://host[:port]: the client signs /v1/..., so a path prefix could never
# authenticate; a local or authorised staging bridge) lifts the bridge hold with per-device dk1
# signing, and permits cleartext to 10.0.2.2 / localhost / 127.0.0.1 only (plugins/withQaBridgeCleartext.js). Both are
# passed through to Metro and Gradle and verified in the APK; without them the bridge stays off.
# usage: scripts/build-smartpath-qa.sh [output.apk]
set -euo pipefail
if [[ -n "${EXPO_PUBLIC_SMARTPATH_ENGINE_SEND:-}" ]]; then
  echo "Hajj has no rm-ie-v1 send path (stage H1, receive-only): unset EXPO_PUBLIC_SMARTPATH_ENGINE_SEND." >&2; exit 2
fi
if [[ -n "${EXPO_PUBLIC_SMARTPATH_BRIDGE:-}" ]]; then
  [[ "$EXPO_PUBLIC_SMARTPATH_BRIDGE" == 'device-qa' ]] || { echo "EXPO_PUBLIC_SMARTPATH_BRIDGE must be device-qa (or unset)." >&2; exit 2; }
  url_re='^[Hh][Tt][Tt][Pp][Ss]?://[^[:space:]/?#@]+/?$'
  [[ "${EXPO_PUBLIC_SMARTPATH_BRIDGE_URL:-}" =~ $url_re ]] || { echo 'device-qa needs an origin-only http(s) EXPO_PUBLIC_SMARTPATH_BRIDGE_URL (scheme://host[:port], no path).' >&2; exit 2; }
  export EXPO_PUBLIC_SMARTPATH_BRIDGE EXPO_PUBLIC_SMARTPATH_BRIDGE_URL
  expected_bridge='smartpath-bridge:device-qa'
else
  unset EXPO_PUBLIC_SMARTPATH_BRIDGE_URL
  expected_bridge='smartpath-bridge:off'
fi
out="${1:-}"
[[ -z "$out" || "$out" == /* ]] || out="$PWD/$out"   # relative to the caller, resolved before the cd below
cd "$(dirname "$0")/.."
out="${out:-$PWD/dist/UmrahOffline-SmartPath-QA-arm64.apk}"
[[ -x android/gradlew ]] || { echo 'Run CI=1 npx expo prebuild --platform android --no-install first.' >&2; exit 1; }
unset UMRAH_ADS UMRAH_MESH_BRIDGE_KEY UMRAH_MESH_BRIDGE_URL UMRAH_UMP_DEBUG
unset ORG_GRADLE_PROJECT_UMRAH_UPLOAD_STORE_FILE ORG_GRADLE_PROJECT_UMRAH_UPLOAD_STORE_PASSWORD ORG_GRADLE_PROJECT_UMRAH_UPLOAD_KEY_ALIAS ORG_GRADLE_PROJECT_UMRAH_UPLOAD_KEY_PASSWORD
grep -Eq 'signingConfig.*signingConfigs\.debug' android/app/build.gradle || { echo 'No debug signing fallback.' >&2; exit 1; }
export EXPO_PUBLIC_SMARTPATH_ENGINE=1 NODE_ENV=production
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" ANDROID_SDK_ROOT="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 17)}"
rm -rf android/app/build/generated/assets/react android/app/build/generated/res/react
(cd android && ./gradlew --no-daemon --console=plain ${GRADLE_OFFLINE:+--offline} -PreactNativeArchitectures=arm64-v8a assembleRelease)
apk=android/app/build/outputs/apk/release/app-release.apk
# Capture first: `unzip | grep -q` would fail under pipefail when grep stops reading early.
listing="$(unzip -Z1 "$apk")"
grep -qx 'lib/arm64-v8a/libinfoengine.so' <<<"$listing" || { echo 'Engine library missing from the QA APK.' >&2; exit 1; }
# Only known mark values (Hermes string-table entries are packed back to back; see check-smartpath-off.sh).
bundle="$(unzip -p "$apk" assets/index.android.bundle | LC_ALL=C grep -aoE 'smartpath-engine-build:(on|off)|smartpath-engine-send:(off|gated|force)|smartpath-bridge:(off|device-qa)' || true)"
marks="$({ grep '^smartpath-engine-build:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
[[ "$marks" == 'smartpath-engine-build:on' ]] || { echo "JS bundle flag mark is '${marks}', expected only :on." >&2; exit 1; }
send_marks="$({ grep '^smartpath-engine-send:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
[[ "$send_marks" == 'smartpath-engine-send:off' ]] || { echo "JS bundle send mark is '${send_marks}', expected only smartpath-engine-send:off (check .env files)." >&2; exit 1; }
bridge_marks="$({ grep '^smartpath-bridge:' <<<"$bundle" || true; } | sort -u | paste -sd' ' -)"
[[ "$bridge_marks" == "$expected_bridge" ]] || { echo "JS bundle bridge mark is '${bridge_marks}', expected only ${expected_bridge}." >&2; exit 1; }
echo "SmartPath QA build marks: ${marks} ${send_marks} ${bridge_marks}"
aapt2="$(find "$ANDROID_HOME/build-tools" -type f -name aapt2 | sort -r | head -n 1)"
manifest="$("$aapt2" dump xmltree --file AndroidManifest.xml "$apk")"
resources="$("$aapt2" dump resources "$apk")"
if [[ "$expected_bridge" == 'smartpath-bridge:device-qa' ]]; then
  grep -q 'networkSecurityConfig' <<<"$manifest" || { echo 'device-qa APK has no networkSecurityConfig (QA cleartext missing).' >&2; exit 1; }
  nsc_path="$(grep -A3 'xml/smartpath_qa_bridge_network_security' <<<"$resources" | grep -oE '(res/[^ ]+\.xml)' | head -n 1 || true)"
  [[ -n "$nsc_path" ]] || { echo 'device-qa APK has no smartpath_qa_bridge_network_security resource.' >&2; exit 1; }
  nsc="$("$aapt2" dump xmltree --file "$nsc_path" "$apk")"
  # Structural: element by element, attributes included (scripts/check-qa-network-security.mjs).
  nsc_summary="$(node scripts/check-qa-network-security.mjs <<<"$nsc")" || exit 1
  [[ -n "$nsc_summary" ]] || { echo 'QA network security config check printed nothing; refusing the APK.' >&2; exit 1; }
  echo "QA cleartext ($nsc_path): ${nsc_summary}"
else
  ! grep -q 'networkSecurityConfig' <<<"$manifest" || { echo 'APK without device-qa has a networkSecurityConfig.' >&2; exit 1; }
  ! grep -q 'smartpath_qa_bridge' <<<"$resources" || { echo 'APK without device-qa has a smartpath_qa_bridge resource.' >&2; exit 1; }
fi
bash scripts/verify-16kb-alignment.sh "$apk"
# Must be debug-signed: upload-key properties in a Gradle properties file would otherwise sign it for the store.
signer="$(find "$ANDROID_HOME/build-tools" -type f -name apksigner | sort -r | head -n 1)"
certs="$("$signer" verify --print-certs "$apk")"
grep -q 'CN=Android Debug' <<<"$certs" || { echo 'QA APK is not debug-signed; remove UMRAH_UPLOAD_* Gradle properties.' >&2; exit 1; }
mkdir -p "$(dirname "$out")"
cp "$apk" "$out"
shasum -a 256 "$out"
