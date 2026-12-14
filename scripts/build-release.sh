#!/usr/bin/env bash
# Signed release builds (upload key). Usage:
#   KEYSTORE=/path/UmrahOfflineRadar-upload-keystore.jks PASSWORD_FILE=/path/UmrahOfflineRadar_PASSWORD_PRIVATE.txt scripts/build-release.sh qa          # Google TEST ads (device/emulator QA)
#   KEYSTORE=... PASSWORD_FILE=... scripts/build-release.sh production                                                                                   # Play AAB + APK, real AdMob IDs
# production refuses to start while admob.production.json still has placeholders (checked in app.config.ts).
# The password is read from the file into env vars for Gradle; it is never printed or put on a command line.
# Shared factory box: wrap with /workspace/factory/scripts/build-lock.sh and keep Gradle at ~1.5 GB.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:?usage: build-release.sh production|qa}"
# The experimental SmartPath engine (src/config/featureFlags.ts) is QA-only and never enabled by this script.
# Refuse an obvious leak early; scripts/check-smartpath-off.sh checks the built artifacts at the end regardless.
# The QA internet bridge (EXPO_PUBLIC_SMARTPATH_BRIDGE / _URL, src/config/bridge.ts) is refused the same way: it would
# lift the bridge hold and let Gradle add QA cleartext to a store-signed build.
smartpath_flag_set() {
  [[ -n "${EXPO_PUBLIC_SMARTPATH_ENGINE:-}" || -n "${EXPO_PUBLIC_SMARTPATH_ENGINE_SEND:-}" ]] ||
    [[ -n "${EXPO_PUBLIC_SMARTPATH_BRIDGE:-}" || -n "${EXPO_PUBLIC_SMARTPATH_BRIDGE_URL:-}" ]] ||
    grep -Eqs '^[[:space:]]*(export[[:space:]]+)?EXPO_PUBLIC_SMARTPATH_(ENGINE(_SEND)?|BRIDGE(_URL)?)[[:space:]]*[=:]' .env .env.local .env.production .env.production.local
}
if smartpath_flag_set; then echo "Unset EXPO_PUBLIC_SMARTPATH_ENGINE, EXPO_PUBLIC_SMARTPATH_ENGINE_SEND, EXPO_PUBLIC_SMARTPATH_BRIDGE and EXPO_PUBLIC_SMARTPATH_BRIDGE_URL (shell and .env files) for release builds" >&2; exit 2; fi
# Gradle does not track the flag for the JS bundle: never reuse one from an earlier (possibly flag-on) build.
rm -rf android/app/build/generated/assets/react android/app/build/generated/res/react
: "${KEYSTORE:?set KEYSTORE}"; : "${PASSWORD_FILE:?set PASSWORD_FILE}"
[[ -f "$KEYSTORE" && -f "$PASSWORD_FILE" ]] || { echo "keystore or password file missing" >&2; exit 2; }
if [[ "$MODE" == production ]]; then export UMRAH_ADS=production; else unset UMRAH_ADS; fi
# ISL fix r3 (B-R2-5): blocking content-channel check before anything is bundled (project scan + channel/profile check).
node scripts/checkContentChannel.js --pre-bundle . || { echo "content channel check failed: no internal review content in a signed build" >&2; exit 2; }
export ANDROID_HOME=/home/box/android-sdk ANDROID_SDK_ROOT=/home/box/android-sdk
export JAVA_HOME=/workspace/tmpw/jdk/jdk-17.0.21+9; export PATH="$JAVA_HOME/bin:$PATH"
if [[ "${SKIP_PREBUILD:-0}" != 1 ]]; then
CI=1 npx expo prebuild --clean --platform android --no-install
# Pre-release suffix (e.g. 11.3.1-interop): prebuild uses the numeric part; put the full name back on versionName.
FULL_VERSION="$(sed -n "s/^const VERSION = '\(.*\)';/\1/p" app.config.ts)"
if [[ "$FULL_VERSION" == *-* ]]; then sed -i -E "s/versionName \"[^\"]*\"/versionName \"${FULL_VERSION}\"/" android/app/build.gradle; fi
grep -m1 'versionName' android/app/build.gradle
# Gradle memory for the shared box (prebuild writes 2 GB+ defaults).
sed -i "s/^org.gradle.jvmargs=.*/org.gradle.jvmargs=-Xmx${GRADLE_XMX:-3584m} -XX:MaxMetaspaceSize=768m -XX:ReservedCodeCacheSize=256m -XX:+UseParallelGC/" android/gradle.properties
# Ensure the file ends with a newline so later appends do not glue onto the last property.
printf '\n' >> android/gradle.properties
grep -q "^org.gradle.workers.max" android/gradle.properties || echo "org.gradle.workers.max=${MAX_WORKERS:-1}" >> android/gradle.properties
# Box has 16 GB shared RAM: cap Kotlin daemon heap and native (ninja) parallelism
grep -q '^kotlin.daemon.jvmargs' android/gradle.properties || echo "kotlin.daemon.jvmargs=-Xmx${KOTLIN_XMX:-1024m}" >> android/gradle.properties
if [ -n "${THROTTLED_CMAKE_DIR:-}" ] && [ -x "$THROTTLED_CMAKE_DIR/bin/cmake" ]; then
  printf "sdk.dir=%s\ncmake.dir=%s\n" "$ANDROID_HOME" "$THROTTLED_CMAKE_DIR" >> android/local.properties
fi
fi # SKIP_PREBUILD=1 resumes an existing android/ (OOM retry on the shared box)
export ORG_GRADLE_PROJECT_UMRAH_UPLOAD_STORE_FILE="$KEYSTORE"
export ORG_GRADLE_PROJECT_UMRAH_UPLOAD_KEY_ALIAS="${KEY_ALIAS:-umrahoffline-upload}"
ORG_GRADLE_PROJECT_UMRAH_UPLOAD_STORE_PASSWORD="$(cat "$PASSWORD_FILE")"; export ORG_GRADLE_PROJECT_UMRAH_UPLOAD_STORE_PASSWORD
export ORG_GRADLE_PROJECT_UMRAH_UPLOAD_KEY_PASSWORD="$ORG_GRADLE_PROJECT_UMRAH_UPLOAD_STORE_PASSWORD"
export NODE_ENV=production
# ISL fix r5: never let the post-bundle gate below see an artifact from an earlier build.
rm -rf android/app/build/outputs/bundle/release android/app/build/outputs/apk/release
cd android
# Play needs arm64-v8a + armeabi-v7a; x86_64 covers emulators/Chromebooks.
./gradlew --no-daemon -Dorg.gradle.jvmargs="-Xmx${GRADLE_XMX:-3584m} -XX:MaxMetaspaceSize=768m -XX:ReservedCodeCacheSize=256m -XX:+UseParallelGC" --max-workers="${MAX_WORKERS:-2}" --console=plain ${GRADLE_QUIET:---quiet} \
  -PreactNativeArchitectures="${ABIS:-armeabi-v7a,arm64-v8a,x86_64}" ${GRADLE_EXTRA:-} ${TASKS:-bundleRelease assembleRelease}
cd ..
shopt -s nullglob
artifacts=(android/app/build/outputs/bundle/release/*.aab android/app/build/outputs/apk/release/*.apk)
# ISL fix r5 post-bundle check (an EARLY WARNING since fix r6; the release gate is release-verifier/rv verify + eligible), on the artifacts themselves, in a fresh node process (no
# NODE_OPTIONS, no preload; it loads nothing from the app, Metro or Babel config). Fails closed when there is no artifact.
# A rejected artifact is renamed so it cannot be uploaded by mistake.
if [[ ${#artifacts[@]} -eq 0 ]]; then echo "no release artifact found: the post-bundle content gate cannot check the build (fail closed)" >&2; exit 2; fi
if ! env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js "${artifacts[@]}"; then
  for a in "${artifacts[@]}"; do mv -f "$a" "$a.content-gate-rejected"; done
  echo "post-bundle content gate failed: excluded recordings or internal review content in the release artifact; renamed to *.content-gate-rejected" >&2
  exit 2
fi
bash scripts/check-smartpath-off.sh "${artifacts[@]}"
