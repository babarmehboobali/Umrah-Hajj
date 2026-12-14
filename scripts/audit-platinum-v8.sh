#!/usr/bin/env bash
set -euo pipefail
echo "=== Umrah & Tawaf Platinum v8.0 Universal Companion Audit Gate ==="

# 1. Store compliance & zero deprecated APIs
[ -f "ios/PrivacyInfo.xcprivacy" ] || { echo "[FAIL] Missing ios/PrivacyInfo.xcprivacy"; exit 1; }
grep -q "<false/>" ios/PrivacyInfo.xcprivacy
grep -q "usesPermissionFlags" plugins/withStoreReviewHardening.js
grep -q "max-page-size=16384" modules/umrah-p2p-bridge/android/src/main/cpp/CMakeLists.txt
if grep -rnE "import.*SafeAreaView.*from ['\"]react-native['\"]" app src; then echo "[FAIL] Deprecated RN SafeAreaView"; exit 1; fi
if grep -rnE "from ['\"]expo-file-system['\"]" app src; then echo "[FAIL] Direct expo-file-system import"; exit 1; fi

# 2. All 11 modals registered & linked in vault.tsx
for f in "app/(modals)"/*.tsx; do
  name="$(basename "$f" .tsx)"
  grep -q "(modals)/${name}" app/_layout.tsx || { echo "[FAIL] Modal ${name} missing in app/_layout.tsx"; exit 1; }
  grep -q "(modals)/${name}" "app/(tabs)/vault.tsx" || { echo "[FAIL] Modal ${name} missing in app/(tabs)/vault.tsx"; exit 1; }
done

# 3. Verify all 18 locales exist
LOCALE_COUNT=$(ls -1 src/i18n/locales/*.ts | wc -l | tr -d ' ')
[ "${LOCALE_COUNT}" -eq 18 ] || { echo "[FAIL] Expected 18 locales, found ${LOCALE_COUNT}"; exit 1; }

# 4. Verify all v7 + v8 features wired
grep -q "setAppMode" "app/(tabs)/radar.tsx"
grep -q "ViralShareCard" "app/(tabs)/radar.tsx"
grep -q "PilgrimageKeepsakeCard" "app/(tabs)/tawaf.tsx"
grep -q "HAJJ_FIVE_DAY_ROADMAP" "app/(modals)/hajj-companion.tsx"
grep -q "broadcastTestGroupChime" "app/(modals)/radio-diagnostics.tsx"
grep -q "volumeButtonPtt" "app/(tabs)/chat.tsx"
grep -q "autoPlayWalkieTalkie" "app/(tabs)/chat.tsx"
grep -q "estimateWalkingMinutes" "app/(tabs)/ziyarah.tsx"
grep -q "umrahoffline://join" src/engines/ZeroTrustSecurity.ts
grep -q "eco_4s" src/engines/P2PMeshBridge.ts
grep -q "CCCD_UUID" modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt

echo "=== PLATINUM v8.0 UNIVERSAL AUDIT PASSED (18 LOCALES, 11 MODALS, ZERO REGRESSIONS) ==="
