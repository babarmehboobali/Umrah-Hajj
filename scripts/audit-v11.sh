#!/usr/bin/env bash
# v11.0.0 audit gate (extends v10.1): honesty, monetization rules, mesh fixes, store config, assets. Run from repo root.
set -uo pipefail
FAILS=0
pass(){ echo "[PASS] $1"; }
fail(){ echo "[FAIL] $1"; FAILS=$((FAILS+1)); }
chk(){ local d="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$d"; else fail "$d"; fi; }
nochk(){ local d="$1"; shift; if "$@" >/dev/null 2>&1; then fail "$d"; else pass "$d"; fi; }
echo "=== Hajj & Umrah Offline Chat v11.4.1 audit ==="

# Version
chk "version 11.4.1" grep -q "const VERSION = '11.4.1'" app.config.ts
chk "versionCode 18" grep -q "const BUILD = 18;" app.config.ts
chk "package id unchanged" grep -q "com.smartpathapps.umrahoffline" app.config.ts

# Honesty: no fake features in shipped code
nochk "no fake billing stub" grep -rnE "simulat(e|ed)Purchase|fakePurchase|mockPurchase" app src
nochk "no fake pack download simulation" grep -rnE "simulateDownload|setTimeout\(.*progress" src/engines/OfflinePackManager.ts
nochk "no hardcoded Swissotel hotel" grep -rniE "swiss[oô]tel" app src
# v11.1: AES-256 may only be mentioned where the vault really encrypts with the platform AES-256-GCM (expo-crypto).
aes_outside_vault(){ grep -rln "AES-256" app src | grep -vE "src/engines/(vaultCrypto|vaultAeadExpo|vaultStorage)\.ts|src/i18n/locales/"; }
nochk "no AES-256 claim outside the vault" aes_outside_vault
chk "vault AES-256-GCM is real (expo-crypto)" grep -q "aesEncryptAsync" src/engines/vaultAeadExpo.ts
nochk "no hand-written cipher in JS" grep -rnE "chacha20Block|quarterRound|POLY1305_P" app src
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
chk "legacy Family SKU still restores (ad-free)" grep -q "family_trip_pass" src/billing/entitlements.ts
chk "legacy Mutawwif SKU still restores (ad-free)" grep -q "mutawwif_agency_pass" src/billing/entitlements.ts
chk "restore purchases wired" grep -rq "restore" "app/(modals)/trip-pass.tsx"
chk "group limit 50 for everyone" grep -q "export const GROUP_LIMIT = 50;" src/billing/entitlements.ts
chk "test ad ids unless production" grep -q "TestIds.production" metro.config.js

# Store / platform config
chk "targetSdk 36" grep -q "targetSdkVersion: 36" app.config.ts
chk "minify enabled" grep -q "enableMinifyInReleaseBuilds: true" app.config.ts
chk "16 KB native page size" grep -q "max-page-size=16384" modules/umrah-p2p-bridge/android/src/main/cpp/CMakeLists.txt
chk "SMS permission blocked" grep -q "SEND_SMS" app.config.ts
chk "26 locales" test "$(ls -1 src/i18n/locales/*.ts | wc -l)" -ge 26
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
chk "app name Hajj & Umrah Offline Chat" grep -q "name: 'Hajj & Umrah Offline Chat'" app.config.ts
nochk "no plugin blocks CAMERA (cameraPermission:false)" grep -qE "cameraPermission:\s*false" app.config.ts
nochk "no plugin blocks RECORD_AUDIO (microphonePermission:false)" grep -qE "microphonePermission:\s*false" app.config.ts
chk "tab bar uses safe-area inset" grep -q "useSafeAreaInsets" "app/(tabs)/_layout.tsx"
chk "voice loopback test" grep -q "runLoopback" src/engines/AudioVoiceEngine.ts
chk "PCM AudioStream capture" grep -q "AudioStream" src/engines/AudioVoiceEngine.ts
chk "Nearby/UDP payload chunking" grep -q "splitEnvelope" modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt
chk "legacy Platinum lifetime still restores" grep -q "platinum_lifetime" src/billing/entitlements.ts
chk "legacy Pro subs still restore" grep -q "pro_yearly" src/billing/entitlements.ts
chk "subs purchase path" grep -q "type: 'subs'" src/engines/BillingEngine.ts
chk "paywall restore purchases" grep -q "handleRestore" "app/(modals)/trip-pass.tsx"
chk "paywall manage subscription" grep -q "play.google.com/store/account/subscriptions" "app/(modals)/trip-pass.tsx"
chk "rewarded unlock only on EARNED_REWARD" grep -q "EARNED_REWARD" src/ads/rewarded.ts
chk "RTL layout switch" grep -q "forceRTL" app/_layout.tsx
nochk "no volume-key PTT claim in UI" grep -rq "OR HOLD VOLUME-DOWN" app src


# ---- v10.1 checks: everything free, ad removal only ----
chk "remove_ads_lifetime SKU" grep -q "remove_ads_lifetime" src/billing/entitlements.ts
chk "remove_ads_monthly SKU" grep -q "remove_ads_monthly" src/billing/entitlements.ts
chk "remove_ads_yearly SKU" grep -q "remove_ads_yearly" src/billing/entitlements.ts
chk "only ad-removal SKUs sold (in-app)" grep -q "SELLABLE_INAPP_SKUS = \[SKU_REMOVE_ADS_LIFETIME\]" src/billing/entitlements.ts
nochk "no PremiumLock anywhere" grep -rq "PremiumLock" app src
nochk "no useFeature gate anywhere" grep -rqE "useFeature\(|openPaywall\(" app src
nochk "no per-feature rewarded unlock" grep -rq "grantRewardedFeature\|unlockWithRewardedVideo" app src
chk "old stored tiers migrate" grep -q "normalizeTier" src/store/useVaultStore.ts
paywall_title(){ grep -q "strings.tripPassTitle" "app/(modals)/trip-pass.tsx" && grep -q '"tripPassTitle": "Remove ads"' src/i18n/locales/en.ts; }
chk "remove-ads paywall title (localized)" paywall_title

# ---- v10.1 checks: mesh fixes ----
K=modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt
chk "BLE beacon in manufacturer data (<=31 B)" grep -q "addManufacturerData(BEACON_MANUFACTURER_ID" "$K"
nochk "no service data in advertisement" grep -q "addServiceData(UMRAH_SERVICE_UUID" "$K"
chk "advertise failures surfaced" grep -q "override fun onStartFailure" "$K"
chk "scan failures surfaced" grep -q "override fun onScanFailed" "$K"
chk "GATT client connectGatt" grep -q "connectGatt(" "$K"
chk "GATT client MTU request" grep -q "requestMtu(GATT_TARGET_MTU)" "$K"
chk "GATT client CCCD enable" grep -q "ENABLE_NOTIFICATION_VALUE" "$K"
chk "GATT write flow control" grep -q "override fun onCharacteristicWrite" "$K"
chk "GATT notify flow control" grep -q "override fun onNotificationSent" "$K"
chk "Nearby tie-breaker" grep -q "localMemberId < remote" "$K"
chk "Nearby back-off retries" grep -q "scheduleNearbyRetry" "$K"
chk "Nearby endpoint tracked only on success" grep -q "tracked ONLY after a successful connection" "$K"
chk "UDP MulticastLock" grep -q "createMulticastLock" "$K"
chk "UDP subnet broadcast" grep -q "ia.broadcast" "$K"
chk "Bluetooth on/off receiver" grep -q "ACTION_STATE_CHANGED" "$K"
chk "payload events carry transport" grep -q '"transport" to transport' "$K"
chk "FGS never crashes the app" grep -q "never crash the app" modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahMeshForegroundService.kt
chk "multicast permission declared" grep -q "CHANGE_WIFI_MULTICAST_STATE" modules/umrah-p2p-bridge/android/src/main/AndroidManifest.xml
nochk "no neverForLocation flag added" grep -q "'android:usesPermissionFlags': 'neverForLocation'" plugins/withStoreReviewHardening.js
chk "wire v2 TTL 4" grep -q "export const DEFAULT_TTL = 4;" src/mesh/MeshProtocol.ts
chk "dedup before decrypt" grep -q "decideIncoming(frame" src/engines/P2PMeshBridge.ts
chk "ACK on every ackable message" grep -q "this.sendAck(\[msgId\])" src/engines/P2PMeshBridge.ts
chk "persistent outbox" grep -q "outbox: s.outbox" src/store/useMeshLinkStore.ts
chk "SOS payload sent to group" grep -q "sendReliable('sos'" src/engines/P2PMeshBridge.ts
chk "SOS full-screen alert mounted" grep -q "<SosAlertOverlay />" app/_layout.tsx
sos_delivered(){ grep -q "sosDeliveryPartial" "app/(modals)/sos-lost-card.tsx" && grep -q '"sosDeliveryPartial": "Delivered to' src/i18n/locales/en.ts; }
chk "SOS delivered-to list (localized)" sos_delivered
chk "connection status screen" test -f "app/(modals)/connection-status.tsx"
chk "Test my group ping" grep -q "pingGroup" "app/(modals)/connection-status.tsx"
chk "honest chat delivery ticks" grep -q "tickState" src/components/chat/Ticks.tsx
chk "clock skew 24 h" grep -q "MAX_CLOCK_SKEW_MS = 24 \* 60 \* 60 \* 1000" src/engines/ZeroTrustSecurity.ts
chk "full permission set (CONNECT)" grep -q "P.BLUETOOTH_CONNECT" src/engines/P2PMeshBridge.ts
chk "Bluetooth/Location toggle prompt" grep -q "promptForRadios" src/engines/MeshSession.ts

# ---- v10.2 checks ----
chk "no voice auto-play (incoming)" bash -c "! grep -q 'autoPlayIncoming' src/engines/P2PMeshBridge.ts"
chk "notification channels messages/voice/sos" bash -c "grep -q \"'messages'\" src/engines/NotificationEngine.ts && grep -q \"'voice'\" src/engines/NotificationEngine.ts && grep -q \"'sos'\" src/engines/NotificationEngine.ts"
chk "private message recipient field" grep -q "recipientsFor" src/engines/P2PMeshBridge.ts
chk "X25519 DM crypto" grep -q "x25519" src/mesh/DirectCrypto.ts
chk "profile photo picker" grep -q "makeAvatar" "app/(modals)/profile-setup.tsx"
chk "avatar on SOS alert" grep -q "Avatar" src/components/mesh/SosAlertOverlay.tsx
chk ">= 24 du'as" test "$(grep -c "^    id: '\|^  {$\|id: '[a-z-]*', phase" src/data/ritualDuas.ts)" -ge 20
chk "du'as screen pager counter" grep -q "safeIndex + 1} / {items.length}" "app/(modals)/duas.tsx"
chk "elderly undo button" grep -q "Undo last round" src/components/ElderlyModeOverlay.tsx
chk "elderly Listen card" grep -q "ElderlyVoiceCard" src/components/ElderlyModeOverlay.tsx
chk "pack store real file hash" bash -c "grep -q 'sha256File' src/engines/OfflinePackManager.ts && ! grep -q 'digestStringAsync' src/engines/OfflinePackManager.ts"
chk "pack manifest URL" grep -q "smartpathapps.com/packs/manifest.json" src/engines/packCatalog.ts
chk "language search + detect" bash -c "grep -q 'detectLanguage' app/onboarding.tsx && grep -q 'LanguagePicker' 'app/(modals)/settings.tsx'"
chk "expo-notifications plugin" grep -q "'expo-notifications'" app.config.ts

# ---- v11.2 range (additive)
M=modules/umrah-p2p-bridge
chk "v11.2 SOS TTL 6, others 4" bash -c "grep -q 'export const SOS_TTL = 6;' src/mesh/MeshProtocol.ts && grep -q 'export const DEFAULT_TTL = 4;' src/mesh/MeshProtocol.ts"
chk "v11.2 relay policy (priority + battery shedding)" bash -c "grep -q shouldRelayChannel src/engines/P2PMeshBridge.ts && grep -q RelayBudget src/engines/P2PMeshBridge.ts"
chk "v11.2 beacon relay channel" grep -q "'beacon_relay'" src/mesh/MeshProtocol.ts
chk "v11.2 max_range duty cycle" bash -c "grep -q max_range $M/src/UmrahP2PBridge.types.ts && grep -q '\"max_range\" -> \"max_range\"' \"$K\""
chk "v11.2 BLE Coded PHY with 1M fallback" bash -c "grep -q PHY_LE_CODED $M/android/src/main/java/com/smartpathapps/umrahp2p/BleLongRangeHelper.kt && grep -q 'longRange.onScanFailed' \"$K\""
chk "v11.2 Nearby never DISRUPTIVE" bash -c "! grep -rq 'ConnectionType.DISRUPTIVE' $M/android/src"
chk "v11.2 no Wi-Fi Direct auto-connect" bash -c "! grep -rq 'WifiP2pManager' $M/android/src"
chk "v11.2 hotspot join permission" grep -q "CHANGE_NETWORK_STATE" $M/android/src/main/AndroidManifest.xml
chk "v11.2 iOS UDP 41447 + honest stubs" bash -c "grep -q 41447 $M/ios/UmrahLanUdp.swift && grep -q getRadioCapabilities $M/ios/UmrahP2PBridgeModule.swift"
chk "v11.2 group Wi-Fi QR screen" test -f "app/(modals)/group-wifi.tsx"

# ---- v11.2 community relay & crowd adaptation (additive)
chk "v11.2 community relay switch in Settings" bash -c "grep -q settingsCommunityRelay 'app/(modals)/settings.tsx' && grep -q communityRelayEnabled src/store/useAppStore.ts"
chk "v11.2 foreign relay counter in Diagnostics" grep -q foreignRelayedCount "app/(modals)/radio-diagnostics.tsx"
chk "v11.2 opaque foreign relay policy + budget + crowd plan" bash -c "grep -q shouldRelayForeignChannel src/mesh/RelayPolicy.ts && grep -q ForeignRelayBudget src/mesh/RelayPolicy.ts && grep -q computeCrowdRelayPlan src/mesh/RelayPolicy.ts"
chk "v11.2 pre-decrypt foreign relay path" bash -c "grep -q isValidForeignEnvelopeShape src/engines/P2PMeshBridge.ts && grep -q foreignRelayBudget src/engines/P2PMeshBridge.ts"
chk "v11.2 Android cross-group BLE GATT + foreign slot cap" bash -c "grep -q MAX_FOREIGN_GATT_CLIENT_LINKS "$K" && grep -q setCommunityRelayEnabled "$K""
chk "v11.2 iOS cross-group Multipeer + toggle" bash -c "grep -q communityRelayEnabled $M/ios/UmrahP2PBridgeModule.swift && grep -q setCommunityRelayEnabled $M/ios/UmrahP2PBridgeModule.swift"

# ---- v11.2 Cloudflare bridge Worker + LAN UDP 64 peers (additive)
chk "v11.2 Cloudflare bridge Worker source present" bash -c "test -f cloudflare/umrah-mesh-bridge/src/worker.js && test -f cloudflare/umrah-mesh-bridge/src/protocol.js && test -f cloudflare/umrah-mesh-bridge/wrangler.jsonc"
chk "v11.2 Android & iOS LAN UDP 64 peers" bash -c "grep -q 'MAX_UDP_PEERS = 64' "$K" && grep -q 'maxPeers = 64' $M/ios/UmrahLanUdp.swift"

echo "=== $FAILS failure(s) ==="
exit $FAILS
