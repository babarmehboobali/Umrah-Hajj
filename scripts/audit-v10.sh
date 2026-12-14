#!/usr/bin/env bash
# v9.0.0 audit gate: honesty, monetization rules, store config, assets. Run from repo root.
set -uo pipefail
FAILS=0
pass(){ echo "[PASS] $1"; }
fail(){ echo "[FAIL] $1"; FAILS=$((FAILS+1)); }
chk(){ local d="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$d"; else fail "$d"; fi; }
nochk(){ local d="$1"; shift; if "$@" >/dev/null 2>&1; then fail "$d"; else pass "$d"; fi; }
echo "=== Hajj & Umrah Offline Radar v10.0.0 audit ==="

# Version
chk "version 10.0.0" grep -q "const VERSION = '10.0.0'" app.config.ts
chk "versionCode 10" grep -q "const BUILD = 10;" app.config.ts
chk "package id unchanged" grep -q "com.smartpathapps.umrahoffline" app.config.ts

# Honesty: no fake features in shipped code
nochk "no fake billing stub" grep -rnE "simulat(e|ed)Purchase|fakePurchase|mockPurchase" app src
nochk "no fake pack download simulation" grep -rnE "simulateDownload|setTimeout\(.*progress" src/engines/OfflinePackManager.ts
nochk "no hardcoded Swissotel hotel" grep -rniE "swiss[oô]tel" app src
nochk "no AES-256 claim" grep -rn "AES-256" app src
nochk "no Wi-Fi Direct claim" grep -rni "wi-fi direct" app src/i18n
nochk "no full-duplex claim" grep -rni "full.duplex" app src/i18n
nochk "no OCR library import" grep -rnE "from ['\"](react-native-text-recognition|@react-native-ml-kit|expo-text-recognition)" app src
chk "demo peers dev-only" grep -q "__DEV__ && this.devDemoRequested" src/engines/P2PMeshBridge.ts
nochk "no shared default memberId 101" grep -rnE "memberId: ?101\b" src

# Monetization rules
chk "UMP consent before ads (AdsBootstrap)" grep -q "consent" src/components/ads/AdsBootstrap.tsx
chk "rewarded +6h" grep -q "adFreeHoursPerReward: 6," src/ads/adPolicy.ts
chk "24h ad-free cap" grep -q "adFreeMaxHours: 24," src/ads/adPolicy.ts
chk "interstitial >=180 s" grep -q "interstitialMinIntervalMs: 180_000" src/ads/adPolicy.ts
chk "app-open >=4 h background" grep -q "appOpenMinBackgroundMs: 4 \* HOUR_MS" src/ads/adPolicy.ts
for f in "app/(tabs)/tawaf.tsx" "app/(tabs)/guide.tsx" "app/(modals)/hajj-companion.tsx" "app/(modals)/sos-lost-card.tsx"; do
  chk "sacred/SOS screen suppresses ads: $f" grep -q "useSacredScreen" "$f"
  nochk "no banner on $f" grep -q "BannerAdSlot" "$f"
done
chk "Family SKU" grep -q "family_trip_pass" src/billing/entitlements.ts
chk "Mutawwif SKU" grep -q "mutawwif_agency_pass" src/billing/entitlements.ts
chk "restore purchases wired" grep -rq "restore" "app/(modals)/trip-pass.tsx"
chk "free group cap 6" grep -qE "free: ?6" src/billing/entitlements.ts
chk "test ad ids unless production" grep -q "TestIds.production" metro.config.js

# Store / platform config
chk "targetSdk 36" grep -q "targetSdkVersion: 36" app.config.ts
chk "minify enabled" grep -q "enableMinifyInReleaseBuilds: true" app.config.ts
chk "16 KB native page size" grep -q "max-page-size=16384" modules/umrah-p2p-bridge/android/src/main/cpp/CMakeLists.txt
chk "SMS permission blocked" grep -q "SEND_SMS" app.config.ts
chk "18 locales" test "$(ls -1 src/i18n/locales/*.ts | wc -l)" -eq 18
chk "legal config present" test -f src/config/legal.ts
chk "settings modal registered" grep -q "(modals)/settings" app/_layout.tsx
chk "onboarding route" test -f app/onboarding.tsx

# Assets
for a in assets/maps/makkah_haram_z15.pmtiles assets/maps/madinah_nabawi_z15.pmtiles assets/audio/quran_002201.mp3 assets/audio/quran_002125.mp3 assets/audio/quran_002158.mp3 assets/icon.png assets/adaptive-icon.png assets/splash-icon.png; do
  chk "asset $a" test -s "$a"
done
chk "pmtiles in metro assetExts" grep -q "pmtiles" metro.config.js

# Control characters (v8 had a literal backspace inside a regex)
nochk "no stray control chars in source" rg -q $'[\x01-\x08\x0b\x0c\x0e-\x1f]' app src plugins


# ---- v10 checks ----
chk "app name Hajj & Umrah Offline Radar" grep -q "name: 'Hajj & Umrah Offline Radar'" app.config.ts
nochk "no plugin blocks CAMERA (cameraPermission:false)" grep -qE "cameraPermission:\s*false" app.config.ts
nochk "no plugin blocks RECORD_AUDIO (microphonePermission:false)" grep -qE "microphonePermission:\s*false" app.config.ts
chk "tab bar uses safe-area inset" grep -q "useSafeAreaInsets" "app/(tabs)/_layout.tsx"
chk "voice loopback test" grep -q "runLoopback" src/engines/AudioVoiceEngine.ts
chk "PCM AudioStream capture" grep -q "AudioStream" src/engines/AudioVoiceEngine.ts
chk "Nearby/UDP payload chunking" grep -q "splitEnvelope" modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt
chk "Platinum lifetime SKU" grep -q "platinum_lifetime" src/billing/entitlements.ts
chk "Pro monthly + yearly SKUs" grep -q "pro_yearly" src/billing/entitlements.ts
chk "subs purchase path" grep -q "type: 'subs'" src/engines/BillingEngine.ts
chk "paywall lists every premium feature" grep -q "PREMIUM_FEATURES" "app/(modals)/trip-pass.tsx"
chk "paywall restore purchases" grep -q "handleRestore" "app/(modals)/trip-pass.tsx"
for f in "app/(tabs)/tawaf.tsx:auto_counter" "app/(tabs)/ziyarah.tsx:more_places" "app/(tabs)/ziyarah.tsx:photo_pins" "app/(modals)/permit-vault.tsx:permit_vault" "app/(modals)/group-roster.tsx:leader_tools" "app/(modals)/hajj-companion.tsx:hajj_group_sync" "src/components/RadarControlCard.tsx:bigger_group"; do
  chk "gate ${f##*:} in ${f%%:*}" grep -q "${f##*:}" "${f%%:*}"
done
chk "rewarded unlock only on EARNED_REWARD" grep -q "EARNED_REWARD" src/ads/rewarded.ts
chk "RTL layout switch" grep -q "forceRTL" app/_layout.tsx
nochk "no volume-key PTT claim in UI" grep -rq "OR HOLD VOLUME-DOWN" app src

echo "=== $FAILS failure(s) ==="
exit $FAILS
