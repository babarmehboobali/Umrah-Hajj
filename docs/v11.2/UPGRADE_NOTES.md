# Upgrade notes — Hajj & Umrah Offline Chat 11.2.0 (versionCode 15), features build

The app was renamed from "Hajj & Umrah Offline Radar". Package `com.smartpathapps.umrahoffline` is unchanged.
Branch `v11.2`. The APK and AAB were built from commit `7e2a1a1`; later commits only change docs.
All commits are local only: nothing was pushed to GitHub, uploaded to Play or sent to Hostinger.
This is a **test-ads** arm64 build for internal and device testing, not for the Play production track.

## Status: runtime test pending
Only static checks have run on the box: tsc, Jest, the i18n audit, the Hermes scan, signature, 16 KB alignment and the leak scan.
**This build has not been installed or run on a phone or emulator yet.**
Before any release, test on the MacBook arm64 AVDs or the OnePlus. Cover at least:
- Create group (logcat: no crash) and join by QR or code (badge and notice)
- chat, walkie and call between two devices
- radar pinch and zoom, and the member profile sheet
- elderly mode: auto-play, read-aloud and Replay
- dua play, pause and stop, and the Umrah timer
- splash screen and icon (light and dark)
- Settings → Rate the app

## New in 11.2.0 (features)
1. **Calling.**
   - A phone Call button, shown only when the member opted in to share their number. The number is E.164 and travels in the encrypted hello.
   - Live walkie: near-live Opus segments on fast links, voice notes over BLE, and a one-talker indicator.
2. **Elderly mode.**
   - Faster: a single gate, memo cards, and sensors only run in the arrow card.
   - Auto-plays group voice and reads text aloud (both can be switched off in Settings).
   - Reminds every 30 s for at most 3 min, and respects quiet mode.
   - Big Replay last message and Call family buttons, a large Umrah timer, and sentence-case labels in high contrast.
3. **Join indicator.** Shows whether a member joined by QR, code, invite or leader, as a chat notice and a badge.
4. **Dua player.** Play, pause, resume, stop and progress. One dua plays at a time and it stops when you leave the screen. Targets are 48 dp, and the old tawaf setTimeout hack is gone.
5. **Declutter.** A shared `MoreSection` keeps about 5 primary actions per screen. A dead Walkie button was removed. See `DECLUTTER_PLAN.md`.
6. **Gemini items.** A pocket attenuation offset (Settings → "Phones carried in pockets", 7.5 dB) and DTN priority SOS > location > text > voice. See `GEMINI_ITEMS.md`.
7. **left3 translations.** Local names for Makkah and Madinah (La Mecque, Mekka, La Meca, Mekah, Makka, Maka/Madiina). Local prayer and ritual names in id, ms, ha, sw and so.
8. **Start Umrah timer.** Phases, laps, pause and resume, persisted state, history (up to 30), share, and optional group status.
9. **Radar zoom.** Pinch, + and −, presets of 10/25/50/100/250 m, auto-fit, double-tap to fit, the zoom is remembered, and the rings relabel.
10. **Member profile sheet.** Opens from the radar, friends, roster, chat avatars and elderly mode. It shows:
    - role, join badge, last seen, distance and direction, battery
    - Call, Message and Walkie
    - the medical note, only if that member opted in

    There is also a "My profile" view that shows how others see you.
11. **Human-made look.**
    - A calm deep green and sand palette, tested for WCAG AA.
    - Font weights of 700 or less, a smaller corner radius, and sentence case in all cased locales.
    - Decorative emoji removed from the interface text.
12. **In-app review.** Uses expo-store-review only when the app has been installed 3+ days, launched 5+ times, not asked in the last 90 days, and had no error in 24 h. It never asks on SOS or sacred screens. Settings has a "Rate the app" item that falls back to `market://`.
13. **Rename** to "Hajj & Umrah Offline Chat" everywhere:
    - launcher label, expo name and Gradle project
    - foreground-service notification
    - `appTitle` and every mention of the app name in all 26 locales
    - README and the Play listing text (`store/listing/en-US`)
14. **Graphics.**
    - A new icon: adaptive foreground, background and monochrome layers, plus iOS.
    - Light and dark splash, followed by a short SmartPath Apps screen while the app loads.
    - A Play 512 icon that is pixel-identical to the launcher icon, so the listing should not be rejected for icon mismatch.
    - A 1024×500 feature graphic.
    - Sources and the generator are in `assets/brand-src`.

Unchanged: all features are free. The only paid items are remove-ads: lifetime $6.99, yearly $3.99 and monthly $0.99, plus a rewarded +6 h that stacks to 24 h. There are no ads on sacred or SOS screens.

## Checks (box, static)
- `npx tsc --noEmit`: clean
- Jest: 38 suites, 309/309 passed. This includes tests that run the real (unmocked) logic for zoom, profile, Gemini items, dua player, timer and review, elderly announcer, and palette contrast.
- `scripts/audit-v11.sh`: 0 failures. `scripts/hermes-safety-scan.sh`: 0 failures.
- APK:
  - apksigner verifies (v2) with CN=SmartPath Apps, certificate SHA-256 `be874a0819aec45b175f2b0d1ca9080c6769cb9e240fee699257f8431e5863f4`
  - label "Hajj & Umrah Offline Chat", 11.2.0 (15), arm64-v8a only, targetSdk 36
  - 16 KB alignment: 36/36 `.so` pass
- Leak scan:
  - No keystore password, private key or keystore file in the APK.
  - The bridge key appears only in `assets/app.config`. The client needs it there by design.
  - The bridge key and the password are not in any git commit or the source zip.
- Ads: the only AdMob ID is Google's test ID `ca-app-pub-3940256099942544`.

## Skipped on purpose (needs native work and a device test)
- BLE Coded PHY as the default
- group key wrapping and rotation
- hybrid logical clocks for message order
- GATT ring buffer. GATT write backpressure already exists (a semaphore and the write callback).
- No new geometric motif inside the app screens. The 8-point star is only in the icon, store graphics and splash.
- The emergency medical card labels stay ALL-CAPS on purpose, because paramedics read them at a glance.
- Android 12+ system splash shows only the centre mark. The SmartPath Apps wordmark appears on the short screen that follows it.

## Next requested (not in this build)
- "Share my internet" in groups. The plan is a relay through a member who has internet (the existing bridge, made clearer), plus a button that opens the phone's hotspot and Bluetooth tethering settings. An app cannot turn tethering on by itself.
- Independent code and design review, then fixes.
