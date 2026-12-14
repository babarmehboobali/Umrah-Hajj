# Hajj & Umrah Offline Chat (`com.smartpathapps.umrahoffline`) — v11.2.0

**Repository:** `https://github.com/babarmehboobali/Umrah-Hajj.git`  
**Stack:** Expo SDK 58 (`~58.0.26`), React Native `0.88` (New Architecture / Fabric & TurboModules), TypeScript `5.8` Strict Mode, Reanimated `~4.7.1` + Worklets `~0.13.0`, Zustand + MMKV, SQLite WAL/FTS5, MapLibre `.pmtiles`, Native C++/ObjC++ `libopus` v1.5.2 (16 KB ELF page-aligned).

---

## All 8 Platinum v8.0 Upgrades (100% v7.0 Zero-Regression Preserved)

1. **Dual-Mode Switcher (`Pilgrimage Mode` ↔ `Everyday Radar & Travel Mode`):** Fast mode switcher in `app/(tabs)/radar.tsx` and `src/store/useAppStore.ts` transforming the radar, walkie-talkie, and wayfinder for **Airports, Malls, Stadiums, Road Trips, Flights, Cruises & Hikes** with 1-tap pins (*Parked Car*, *Hotel / Airbnb*, *Airport Gate*, *Child Crowd Guard*, *Convoy Walkie-Talkie*), plus an exportable WhatsApp **Pilgrimage Completion Keepsake Card** (`src/components/PilgrimageKeepsakeCard.tsx`).
2. **Guided Step-by-Step Umrah & 5-Day Hajj Walkthrough:** Interactive 7-step Guided Umrah Journey Stepper (`app/(tabs)/tawaf.tsx`) with IMU circuit tracking, Green-Light Sa'i alerts, and round-by-round offline audio du'a, paired with a Live 5-Day Hajj Roadmap (`app/(modals)/hajj-companion.tsx`, Days 8–13 Dhul Hijjah) that syncs stage progress across paired phones over mesh.
3. **5-Second Viral Group Invite & Offline App Share:** `ViralShareCard.tsx` + `qr-pairing.tsx` + `app/_layout.tsx` (`expo-linking`) adding an Offline App Share Helper (AirDrop / Nearby Share / Store QR), 1-tap WhatsApp deep-link invites (`umrahoffline://join?room=...`), and a one-tap recommendation share card.
4. **Walkie-Talkie, Convoy & Group Radio Upgrade (`app/(tabs)/chat.tsx`, `AudioVoiceEngine.ts`):** Added Volume-Button PTT toggle, Everyday/Convoy & Haram quick status chips (*At Boarding Gate*, *Pulling Over / Rest Stop*, *Wait at Entrance*, *Kids With Me*, *On My Way*), and an Auto-Play Incoming Walkie-Talkie toggle that automatically defers during Prayer Quiet Mode.
5. **Multi-Pin Offline Wayfinder & Photo Anchors (`app/(tabs)/ziyarah.tsx`, `HaramGeoEngine.ts`):** Up to **10 saved offline pins** with optional camera photo snapshots showing live distance, rotating compass arrow, floor delta (`↑1F / ↓1F`), and offline walking time estimates.
6. **Live Radio Diagnostics & Pre-Crowd Ping Test (`app/(modals)/radio-diagnostics.tsx`):** Shows BLE peer RSSI & zone, active transport (`BLE`, `LAN UDP`, `E2EE Relay`), Adaptive Duty-Cycle (`Eco 4s` vs `High-Alert 1s`), OEM Pocket Guard status (with ColorOS/OneUI/HyperOS battery intent launchers), and a 1-tap **Test Group Chime** (880 Hz PCM WAV chime + mesh ping).
7. **18-Language RTL Parity & 2026 Store Hardening:** All **18 locale files** (`en, ar, ur, fa, ps, sd, id, ms, bn, tr, fr, de, es, ru, uz, ha, sw, zh`) with full RTL parity (`ar, ur, fa, ps, sd`), `ios/PrivacyInfo.xcprivacy` (`NSPrivacyTracking: false`), `neverForLocation` manifest plugin, zero SMS permissions, 16 KB ELF alignment, `scripts/audit-platinum-v8.sh`, and Jest suites (`__tests__/coreEngines.test.ts` + `__tests__/v8Universal.test.ts`).

---

## Exact macOS Verification, Map Extraction & Release Build Commands

```bash
# 1. Clone repo & extract Platinum v8.0 Universal Companion
git clone https://github.com/babarmehboobali/Umrah-Hajj.git
cd Umrah-Hajj
unzip -o ~/Downloads/Umrah-Hajj-Platinum-v8-Universal.zip -d .

# 2. Install & align Expo SDK 58 dependencies
npm install && npx expo install --fix

# 3. Run automated v8 regression audit, Jest tests, TypeScript strict check & Expo doctor
npm run audit:v8
npm test
npm run typecheck
npm run doctor

# 4. Extract offline Makkah, Madinah & Hijaz vector maps (~25-35 MB)
npm run maps:extract

# 5. Prebuild native Android & iOS projects (PrivacyInfo.xcprivacy + neverForLocation + 16 KB CMake)
npx expo prebuild --clean

# 6. Build the Android release from a release source tree and verify the final artifact with the INDEPENDENT release
#    verifier (release-verifier/README.md): rv make-source -> build -> rv verify -> rv eligible. Only an artifact that
#    rv eligible reports ELIGIBLE_FOR_DISTRIBUTION may be distributed (signed QA APKs included).
#    scripts/build-release.sh (production|qa, KEYSTORE, PASSWORD_FILE) signs; verify the signed file again.
npm run verify:16kb

# 7. Build iOS Release Archive (Xcode) or via EAS
xcodebuild -workspace ios/UmrahTawafOfflineRadar.xcworkspace   -scheme UmrahTawafOfflineRadar   -configuration Release   -archivePath build/UmrahTawafOfflineRadar.xcarchive archive
# Or via EAS:
# npm run build:android:prod
# npm run build:ios:prod

# 8. Commit & push Platinum v8.0 to GitHub
git add .
git commit -m "feat: Platinum v8.0 Year-Round Viral & Universal Companion release"
git push origin main
```

## Release content gate

Religious text that has not been approved and the excluded Husary recordings must not reach any distributable build.
The gate is the independent release verifier in `release-verifier/`, run only through `release-verifier/rv` from a
trusted checkout (never through npm or EAS hooks): it builds the release input from an exact commit with the excluded
files removed, pins every build-influencing configuration file, checks every file of the final APK / AAB / IPA / .app /
OTA export, and writes a verification record tied to the artifact SHA-256; `rv eligible` is the distribution decision.
The pre-bundle check, the static scan, the Metro stub, `scripts/postBundleContentGate.js` and the EAS hooks are early
warnings only. Out of scope: a compromised build machine or release checker, or a party holding full release
credentials; arbitrarily encoded content is not detected (it is prevented by provenance, the lock and pinned
dependencies). A real EAS worker build, real store signing and a real iOS artifact are not verified yet. Details:
`docs/RELEASE_CONTENT_GATE_IMPACT.md`.
