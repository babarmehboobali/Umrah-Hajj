# UPGRADE_NOTES — Hajj & Umrah Offline Chat 11.4.2 (versionCode 20)

Date: 2026-11-25 (Asia/Karachi, UTC+5). Git tag `v11.4.2` (local only; not pushed).

## What changed

Security pass approved by the user (t302s1523), porting the applicable RoamMesh 1.0.1 review fixes while keeping wire compatibility. Also includes the already-landed 11.4.2 look pass and radio defaults from earlier in this branch.

- Foreign SOS spam can no longer dodge rate limits by rotating sender ids; there is a global and a per-neighbour cap.
- Foreign frames are rate-limited before they are stored or bridged. `flushDtnRelay` respects battery and budget. The DTN cache will evict foreign SOS rather than drop the user’s own group.
- Each sealed group has a fairness cap on foreign relay.
- BitChat text keeps Urdu/Persian ZWNJ and emoji ZWJ; other invisible characters are stripped; NFC is applied.
- The group radio no longer broadcasts the user’s display name.
- Opening the app from a notification does not show an app-open ad. Ads retry once if the phone started offline.
- A join link asks for confirmation after onboarding. Invites that carry the public RoamMesh Nearby key are rejected.
- RoamMesh public frames are not sent across the internet bridge.
- Linked-network requests have a Report button (local log + export/email; nothing sent automatically).
- BitChat identity stamp storage is capped and is no longer persisted.
- Shared Worker HMAC key / quota: documented only; no Worker deploy in this release.
- Look pass (already on this branch): clearer Nearby connection status, SOS “who is alerted” + show-to-security card, Hajj & Umrah tab label, Umrah step scroller, Emergency help shortcuts, grouped More tab, searchable language list.
- Nearby advertising/discovery retry (t314u): if Nearby fails with STATUS_RADIO_ERROR (8007) or another transient error, the app stops and restarts advertising and discovery cleanly and retries with a 2s / 5s / 15s / 30s then 60s backoff while it is in the foreground. Problems shows “Nearby is busy, retrying…” and, after three failures, “Try turning Bluetooth off and on.” The raw status code stays on the Radio diagnostics screen only. Other radios are not touched. The same behaviour was ported to RoamMesh as a local commit (no RoamMesh build).
- Chats empty-state layout (t313u, versionCode 20): the people icon no longer slides under the “Requests from linked networks” row; the “Works without internet or a SIM card” footer is no longer clipped by the taller two-line tab bar. The empty state is in a ScrollView with top spacing and bottom padding equal to the tab bar height (including the safe-area inset) plus a gap. The same bottom padding is applied on Nearby, Hajj & Umrah, Places, More, and the hidden Guide tab. The Nearby connection-status walkie bar is docked below the scrolling content so it cannot cover the last lines. Nearby error 8007 handling was not changed.
- WhatsApp-style HD option for photos and voice (t306u), off by default. Normal quality stays 640 px JPEG under `MAX_PHOTO_B64` and 25 s Opus. On a fast direct link (Nearby / Wi-Fi Direct / LAN) HD photos go up to 1600 px (~400 KB) and voice up to 60 s at a higher bitrate, chunked on the native live channel only. Bluetooth-only HD uses a 960 px size that fits a safe BLE budget, or offers “HD will send when a faster link is available” / “Send normal now”. Relayed, foreign-group, DTN and internet-bridge traffic never carry HD. Receivers cap decodes. Older Hajj and RoamMesh builds ignore HD frames and still get the normal fallback. The same behaviour was ported to RoamMesh as a local commit (no RoamMesh build).

## Why

Crowd-mesh abuse (spoofed SOS, DTN starvation, shared-bridge quota), privacy (radio name), Play UGC (Report), and a safer join-link / reserved-key path. The look pass is from the earlier Perplexity design review the user asked for.

## Files touched (security pass)

`src/mesh/RelayPolicy.ts`, `src/mesh/DtnRelayCache.ts`, `src/mesh/InternetBridge.ts`, `src/mesh/reservedGroupKey.ts`, `src/mesh/peerNames.ts`, `src/engines/P2PMeshBridge.ts`, `src/engines/ZeroTrustSecurity.ts`, `src/engines/NotificationEngine.ts`, `src/interop/bitchat/adapter.ts`, `src/interop/contacts/foreignContacts.ts`, `src/ads/notificationLaunch.ts`, `src/ads/appOpen.ts`, `src/ads/index.ts`, `src/components/ads/AdsBootstrap.tsx`, `app/_layout.tsx`, `app/(modals)/requests.tsx`, `src/i18n/*` (26 locales), tests under `__tests__/`.

## Files touched (Chats / tab layout, t313u)

`src/mesh/nearbyRadioRetry.ts` (new), `modules/umrah-p2p-bridge/android/.../UmrahP2PBridgeModule.kt`, `app/(modals)/connection-status.tsx`, `app/(modals)/radio-diagnostics.tsx`, `__tests__/nearbyRadioRetry.test.ts`, all 26 locales.

`src/theme/tabBarLayout.ts` (new), `app/(tabs)/_layout.tsx`, `app/(tabs)/chat.tsx`, `app/(tabs)/radar.tsx`, `app/(tabs)/tawaf.tsx`, `app/(tabs)/ziyarah.tsx`, `app/(tabs)/vault.tsx`, `app/(tabs)/guide.tsx`, `app/(modals)/connection-status.tsx`, `__tests__/tabBarLayout.test.ts`, `app.config.ts` (`BUILD` 20), `android/app/build.gradle` (`versionCode` 20).

## Files touched (HD media, t306u)

`src/mesh/hdMedia.ts` (new), `src/mesh/MeshProtocol.ts`, `src/mesh/RelayPolicy.ts`, `src/mesh/DtnRelayCache.ts`, `src/engines/P2PMeshBridge.ts`, `src/engines/ImageTools.ts`, `src/engines/AudioVoiceEngine.ts`, `src/types/index.ts`, `app/(modals)/thread.tsx`, `src/i18n/threadCopy.ts`, `src/i18n/translations.ts`, all 26 locales, `__tests__/hdMedia.test.ts`, `docs/v11.4/WHATS_NEW_11.4.2.md`.

## New dependencies / permissions

None.

## Data safety impact

No. Report logs stay on the device until the user exports or emails them. Display names are no longer in the Nearby radio name. No new data types are collected. The internet bridge still uses the existing signed Worker path; public RoamMesh frames are no longer offered to it.

## Test results

- `npx tsc --noEmit`: clean (after the Chats layout pass as well).
- Full Jest after the Nearby 8007 retry and Chats layout pass (versionCode 20): **63 suites, 704 tests, all passed** (includes `__tests__/nearbyRadioRetry.test.ts` and `__tests__/tabBarLayout.test.ts`). After the earlier HD pass the count was 61 suites / 691 tests.

## Known issues

- No KVM on this box, so the signed APK cannot be started in an emulator here. The user started 11.4.2 (versionCode 19) on a real OnePlus 15; versionCode 20 fixes the empty-Chats layout issues found on that phone.
- Shared Cloudflare Worker HMAC key remains compiled into the APK (known; not rotated in this release). See `docs/AUDIT_11.4.2.md` finding #23.

## Play “What’s new”

See `docs/v11.4/WHATS_NEW_11.4.2.md` (26 languages, each ≤ 500 characters).
