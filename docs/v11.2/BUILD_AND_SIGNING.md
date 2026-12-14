# Build & signing — Hajj & Umrah Offline Chat 11.2.0 (vc15)

This folder is enough to rebuild and republish this exact version.
- Source: `HajjUmrahOfflineChat-11.2.0-vc15-source.zip` (git archive), or the git bundle for full history.
- Signing key: kept separately and never put on Drive. The private copy is in `/workspace/app_keys/UmrahOfflineRadar/` on the build box and in your offline backup.
- Bridge HMAC key: kept separately and never put on Drive. It is in `/workspace/umrah-offline/secrets/umrah-mesh-bridge.env`.

## 1. Get the source
```
git clone HajjUmrahOfflineChat-11.2.0-vc15-final.bundle v9 && cd v9 && git checkout v11.2
# or: unzip HajjUmrahOfflineChat-11.2.0-vc15-source.zip -d v9 && cd v9
npm ci
```

## 2. Toolchain (as used on the box)
- Node 20+ and npm, the Expo SDK 58 CLI (`npx expo`), and JDK 17 (Temurin 17.0.21)
- Android SDK: compileSdk 37, targetSdk 36, minSdk 26, NDK 28.2.13676358, build-tools 36+
- Gradle 9.4.1, through the wrapper that prebuild writes

## 3. Verify before building
```
npx tsc --noEmit -p .
npx jest
bash scripts/audit-v11.sh
bash scripts/hermes-safety-scan.sh
```

## 4. Signed build (test ads)
`scripts/build-release.sh` runs `expo prebuild --clean` and then Gradle.
- The password is read from a file into environment variables. It is never printed or put on a command line.
- R8 minify and shrink-resources are enabled, and the keep rules are in `app.config.ts` (`extraProguardRules`).
```
set -a; . /path/to/umrah-mesh-bridge.env; set +a          # exports UMRAH_MESH_BRIDGE_KEY (do not echo it)
export KEYSTORE=/path/UmrahOfflineRadar-upload-keystore.jks
export PASSWORD_FILE=/path/UmrahOfflineRadar_PASSWORD_PRIVATE.txt
# Throttled recipe for a 16 GB machine. Skia translation units peak at about 2 GB each, and unthrottled ninja got the Gradle daemon OOM-killed.
export ABIS=arm64-v8a MAX_WORKERS=1 GRADLE_XMX=2560m KOTLIN_XMX=1024m GRADLE_QUIET=--warn
scripts/make-throttled-cmake.sh /path/cmake-throttled   # copies SDK cmake 3.22.1; its ninja is capped at NINJA_JOBS
export THROTTLED_CMAKE_DIR=/path/cmake-throttled NINJA_JOBS=2
TASKS=assembleRelease scripts/build-release.sh qa    # APK -> android/app/build/outputs/apk/release/app-release.apk
TASKS=bundleRelease  scripts/build-release.sh qa     # AAB -> android/app/build/outputs/bundle/release/app-release.aab
```
- `qa` means Google test ads. `production` uses the real AdMob IDs and refuses to build while `admob.production.json` still has placeholders.
- For Play, build all ABIs with `ABIS=armeabi-v7a,arm64-v8a,x86_64`, or leave `ABIS` unset.
- Run the two tasks one after the other, because prebuild `--clean` wipes `android/`. Copy the outputs and the R8 mapping (`android/app/build/outputs/mapping/release/`) after each run.
- Without a throttled cmake, keep `MAX_WORKERS=1` and close other heavy processes.

## 5. Verify the outputs
```
apksigner verify --print-certs app-release.apk   # CN=SmartPath Apps, SHA-256 be874a0819aec45b175f2b0d1ca9080c6769cb9e240fee699257f8431e5863f4
aapt2 dump badging app-release.apk | grep -E "package:|application-label"   # 11.2.0 / 15 / Hajj & Umrah Offline Chat
jarsigner -verify app-release.aab                 # "jar verified"; the self-signed upload-key warnings are normal
bash scripts/verify-16kb-alignment.sh app-release.apk   # needs llvm-objdump from the NDK on PATH
sha256sum -c SHA256SUMS
```

## 6. Publish (manual, owner only)
- Upload the AAB to Play Console (internal testing first) and upload the mapping zip as the deobfuscation file.
- Paste the listing from `store/listing/en-US`.
- Use the graphics in `store/graphics`: `play-icon-512.png` (identical to the launcher icon) and `feature-graphic-1024x500.png`.
- Rebuild graphics with: `RESVG_DIR=<dir with @resvg/resvg-js> python3 assets/brand-src/brand.py`
- For production, fill `admob.production.json` and build with `production`.
