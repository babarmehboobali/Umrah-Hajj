# Audit 11.4.2: do the RoamMesh review findings apply to Hajj & Umrah Offline Chat?

Date: 2026-11-25 (PKT). Branch `release/11.4.2` (from tag v11.4.1 = 287f994). Line numbers are at commit ff658f2.
Source of findings: `/workspace/roammesh/docs/ai-reviews/claude_2026-11-25.md` plus the RoamMesh 1.0.1 fix commit 0ef4115.
**Applied in 11.4.2** (user approved t302s1523). The findings below are the original list; the “Applied fixes” section at the end records what landed, with tests, and what was intentionally not deployed.

Legend: **APPLIES** = present in Hajj code, needs a fix · **N/A** = feature doesn't exist in Hajj · **OK** = Hajj already handles it.

## Summary table

| # | Finding (RoamMesh) | Hajj verdict | Severity for Hajj | Where in Hajj code |
|---|---|---|---|---|
| 1 | Sender-ID spoofing defeats flood guard / Block; `bySender.clear()` resets everyone | **APPLIES (different shape)**: the foreign-relay budget is keyed on the plaintext origin id `frame.o`, which a modified client can rotate freely. The non-SOS path still has a global cap (12 frames / 24 KB per 10 s) and an LRU origin table (no `clear()`), but **foreign frames labelled `sos` bypass every global cap and are limited only per origin** → rotating `o` gives unlimited relayed "SOS" spam across the crowd. Same in the internet-bridge foreign budget (burns the shared free-tier quota). | **High** | `src/mesh/RelayPolicy.ts:211-217` (SOS branch), `:201` (LRU OK); `src/engines/P2PMeshBridge.ts:230`; `src/mesh/InternetBridge.ts:232, 393` |
| 2 | Spam relayed before the guard looks at it (`dtnCache.add` / `scheduleRelay` before checks) | **APPLIES**: foreign frames go into the DTN carry cache and to the internet bridge *before* any budget check; the budget runs only later in `relay()`. `flushDtnRelay()` then rebroadcasts carried frames on every new link **without the foreign budget or battery tier**. The DTN cache never evicts SOS, so 60 spoofed foreign "SOS" frames fill it and **own-group non-SOS frames are refused** (store-and-forward starvation). | **High** | `src/engines/P2PMeshBridge.ts:1583-1587` (offer + dtnCache.add before guard), `:777-795` (flush bypasses budget/battery); `src/mesh/DtnRelayCache.ts:62-65` |
| 3 | Relay budget starvation between groups | **APPLIES (partial)**: all foreign groups share one budget (12/10 s, 4 per origin). One busy group (or RoamMesh Nearby room traffic relayed by Hajj phones, or spoofed origins) can use the whole window; other groups' chat/location hops get dropped. Real SOS is not starved (separate path), but see #1. | **Medium** | `src/engines/P2PMeshBridge.ts:230`, `src/mesh/RelayPolicy.ts:219-229` |
| 4 | Text filter strips ZWNJ/ZWJ (breaks Urdu/Persian, combined emoji); misses U+061C, U+2028/9, U+2060-2064, U+00AD, tag chars, U+3164; no NFC | **APPLIES**: `sanitizeForeignText` strips U+200B–U+200F, which includes **ZWNJ (U+200C) and ZWJ (U+200D)**. It runs on BitChat messages received **and on the user's own outgoing text** to BitChat, so Urdu/Persian words are mis-joined for Hajj users. Misses the same invisible characters; no NFC. | **Medium** | `src/interop/bitchat/adapter.ts:46-48` (used at :103, :125, :179, :188) |
| 5 | Peer ID contains displayName (privacy broadcast) | **APPLIES** for group radio: the Nearby Connections endpoint name is `${displayName}#${memberId}`, advertised in clear to every phone in range (Nearby service id is shared by all app phones). Hajj users often type their real name. (The new 11.4.2 relay-only radio already uses an opaque name.) | **Medium** (privacy) | `src/engines/P2PMeshBridge.ts:502`; native `UmrahP2PBridgeModule.kt:733, 776, 1100` |
| 6 | Ads already loaded under old settings reach a child after audience change | **N/A**: Hajj has no age/Kid mode or audience switch. | — | — |
| 7 | App-open ad can cover an SOS / notification launch | **APPLIES (partial)**: emergency suppression is derived from mesh-store SOS state (good, `useMeshStore.ts:312`), but **there is no "opened from a notification" skip**, so after ≥4 h in background, tapping an incoming SOS/chat notification can show an app-open ad before the SOS overlay mounts. | **Medium** | `src/ads/appOpen.ts:48-56`; `src/engines/NotificationEngine.ts:50-51` |
| 8 | Ads never retried after an offline start | **APPLIES**: bootstrap runs once; if UMP/init fails offline (common in the Haram), ads stay off for the whole session. Revenue only, no safety impact. | **Low** | `src/components/ads/AdsBootstrap.tsx:23-34` |
| 9 | Ad SDK may start before JS (`delay_app_measurement_init`) | **OK**: `delayAppMeasurementInit: true` is set. | — | `app.config.ts:217` |
| 10 | Deep links: invite held before age answer / joins without gate | Kid part **N/A**. Two small Hajj issues **APPLY**: (a) after onboarding a `join` link **joins and starts the radio with no confirmation** (anyone can push a user into a group by a link); (b) a crafted invite/QR could carry the well-known RoamMesh Nearby key, making a "private" Hajj group readable by every RoamMesh user. (11.4.2 already fixed: an invalid initial join link no longer skips the radio resume.) | **Low** | `app/_layout.tsx:73-83`; `src/engines/ZeroTrustSecurity.ts:99, 129` |
| 11 | Parent-gate digits (ASCII only), 49 problems, no lockout | **N/A**: no parent gate in Hajj. (No other numeric input found that parses user-typed digits with `\d` for a security decision.) | — | — |
| 12 | Hydration-order guard (family guard switching BitChat off before stores load) | **OK / N/A**: no family guard. App/mesh stores are behind `HydrationGate`; the interop store merge only migrates ON once and otherwise keeps the user's flags. | — | `src/components/HydrationGate.tsx:9`; `src/interop/useInteropStore.ts` |
| 13 | Internet-bridge lock undone by screen code | **N/A** (family lock). | — | — |
| 14 | Kid mode still sends avatar / medical info | **N/A** (Kid mode). Adult sharing of phone/medical is opt-in by design. | — | — |
| 15 | Public (Nearby) frames reach the internet bridge | **APPLIES indirectly (cross-app)**: Hajj phones treat RoamMesh public frames as foreign and `offer(frame,'foreign')` them to the shared bridge, spending the shared free-tier quota. RoamMesh 1.0.1 drops them on receive; the Worker-side drop is coded but **not deployed**. Fix on Hajj: recognise the well-known public key and never bridge those frames. | **Low** | `src/engines/P2PMeshBridge.ts:1583` |
| 16 | Public frames carried with community relay off | **OK**: the foreign branch (DTN add, relay, bridge offer) is inside `if (this.communityRelayEnabled …)`; native also drops other groups' payloads when the switch is off. | — | `P2PMeshBridge.ts:1581`; `UmrahP2PBridgeModule.kt:227` |
| 17 | Room history/ordering by sender ts (future ts) | **N/A** for the Nearby room. Foreign contact lists sort by `lastMessageMs` from receive time — **OK**. | — | `src/interop/contacts/foreignContacts.ts:337-339` |
| 18 | Clock jump locks sending / send limit not persisted | **N/A** (Nearby send limiter doesn't exist in Hajj). | — | — |
| 19 | Malay "suka" profanity mask | **N/A**: Hajj has no profanity filter. | — | — |
| 20 | "Report" doesn't report | **APPLIES (policy, Low)**: BitChat strangers can message Hajj users (Requests screen offers Accept/Decline/Block) but there is **no Report** path. Play's UGC policy expects an in-app report mechanism for user-to-user content. | **Low–Medium** (Play policy) | `app/(modals)/requests.tsx`, `src/interop/contacts/foreignContacts.ts` |
| 21 | Per-identity limits on foreign BitChat identities | **APPLIES (Low)**: request/SOS limits are per self-generated BitChat key (rotating keys bypass them; pending requests capped at 50, alerts at 100 — OK), but `reqStamps` grows one entry per new key and is persisted → unbounded storage growth under a key-rotation flood. | **Low** | `src/interop/contacts/foreignContacts.ts:66, 161, 218, 329` |
| 22 | Nearby service ID / Wi-Fi Aware name from package | **OK** for Nearby/BLE: service id is hard-coded `com.smartpathapps.umrahoffline.mesh` in both apps. Wi-Fi Aware service name is per group hash, so Aware never carries other groups (relay works over BLE/Nearby only) — by design. | — | `UmrahP2PBridgeModule.kt:49`; `WifiRangeTransport.kt:230` |
| 23 | Shared bridge Worker + HMAC key in APK; shared quota | **APPLIES (known)**: same Worker and key in both apps; the key can be extracted from the APK. Already on the user's open list ("bridge key moving server-side"). | **Medium** (known) | build-time `UMRAH_MESH_BRIDGE_KEY` |
| 24 | Cross-app share links (`roammesh://`) | **N/A** for Hajj (Hajj uses `umrahoffline://`). | — | — |
| 25 | Nearby needs a group / radio needs a group | Was **APPLIES** (Hajj relayed others' frames only while a group radio ran). **FIXED in 11.4.2 defaults** (relay-only radio, commit 0521eea). | — | `src/engines/MeshSession.ts` (`startRelayOnlyRadio`, `ensureMeshRadio`) |
| 26 | Kid-mode escapes (age change, invite before age, allowlist, onboarding into group-create), age-step hint, anonymous nickname, teens + Nearby, Families reminder, ads SDK ≥ 20.6 for child tags | **N/A**: Hajj has no Kid mode, age screen or public Nearby room. | — | — |

### Count
- **Applies:** 1 (High), 2 (High), 3 (Medium), 4 (Medium), 5 (Medium), 7 (Medium), 23 (Medium, known), 20 (Low–Medium), 8, 10, 15, 21 (Low).
- **Already OK:** 9, 12, 16, 17 (Hajj side), 22.
- **N/A:** 6, 11, 13, 14, 18, 19, 24, 26.
- **Fixed by the 11.4.2 defaults:** 25.

## Proposed fixes (not applied — waiting for the user's OK)
1. **Foreign SOS budget:** give foreign SOS a global cap too (e.g. 20 frames / 10 s across all origins) and rate-limit per immediate neighbour (native `peerId`) in addition to `o`; same in `InternetBridge` foreign budget.
2. **Guard before carry:** run `shouldRelayForeignChannel` + the foreign budget *before* `dtnCache.add` / bridge offer; make `flushDtnRelay` re-check battery tier and budget for foreign items; cap foreign entries in the DTN cache (e.g. ≤ 20 of 60) and allow evicting *foreign* SOS before refusing own-group frames.
3. **Per-group fairness:** split the foreign budget per sealed group hash (rough fairness bucket) or a smaller per-group sub-cap; lower TTL for RoamMesh public frames.
4. **Text filter:** keep U+200C/U+200D, also strip U+061C, U+00AD, U+2028/2029, U+2060–2064, U+E0000–E007F, U+3164; apply `normalize('NFC')`. Add Urdu/Persian/emoji tests.
5. **Opaque peer name** for group radio too (random, rotating per start, `#memberId` suffix kept for native parsing).
6. **App-open ad:** skip when the app is opened from a notification (any channel) and when any SOS is active in mesh or link store.
7. **Ads retry** when the network comes back (one retry per session after offline start).
8. **Join link confirmation** dialog after onboarding; reject the RoamMesh reserved public key in invite/QR decoders and group create.
9. **Don't bridge RoamMesh public frames** (recognise the well-known key).
10. **Report** button on foreign requests/threads (local log + export or email, free).
11. **Bound `reqStamps`** (LRU 500 keys, don't persist stale stamps).

## What 11.4.2 already changed (defaults, t297u)
See commit 0521eea and `src/engines/relayDefaults.ts`: relay-only radio after onboarding, "Skip for now", upgrade migration that keeps users' own choices; tab rename in ff658f2 (t301u).

## Applied fixes (11.4.2, after user OK)

Ported from RoamMesh 1.0.1 (`0ef4115`) where the same code existed, keeping the Hajj/RoamMesh wire format, service IDs, UMRAH1 QR and bridge protocol unchanged.

1. **Foreign SOS budget** — global cap (20 / 10 s) plus a per-neighbour cap (8 / 10 s) that rotating `frame.o` cannot dodge; per-origin cap still applies. Same budget is used by the internet bridge.
2. **Guard before carry** — `shouldRelayForeignChannel` + `wouldAllow` (dry-run) run before `dtnCache.add` and `internetBridge.offer`. `relay()` and `flushDtnRelay` consume the budget at transmit time; flush also re-checks battery. DTN foreign occupancy is capped at 20 of 60; foreign SOS may be evicted so the user’s own group is not starved. Own-group SOS is still never evicted.
3. **Per-group fairness** — when a frame carries a routing tag (`frame.rt`), that sealed group is limited to 6 non-SOS foreign frames / 10 s. Missing `rt` is not bucketed together (old clients stay compatible).
4. **Text filter** — keeps ZWJ (U+200D) and ZWNJ (U+200C); also strips U+061C, U+00AD, U+2028/2029, U+2060–2064, U+3164, tag chars (U+E0000–E007F), and other invisibles; applies NFC.
5. **Opaque radio name** — group Nearby endpoint is `p{hex}#{memberId}` (relay-only stays `r{hex}#{memberId}`). Display names are no longer advertised in the radio name.
6. **App-open ad** — skipped for 15 s after a notification launch (and still suppressed while SOS/emergency is active).
7. **Ads retry** — if consent/init failed because the phone started offline, one retry runs when the network returns.
8. **Join confirmation** — after onboarding, a join link asks before switching groups. Invites, QR payloads and group create reject the well-known RoamMesh public Nearby key.
9. **No public-frame bridge** — frames that verify under the well-known public key are never DTN-cached or offered to / accepted from the internet bridge. Radio community-relay of the opaque ciphertext may continue with TTL ≤ 3.
10. **Report** — BitChat / linked-network requests have a Report control. A private log is saved on the phone; the user can export or email it. Nothing is sent automatically.
11. **Bound `reqStamps`** — LRU of 500 identities; stale stamps are dropped; stamps are no longer persisted.

### Finding #23 — shared bridge Worker and HMAC key (documented only)

The Hajj app and RoamMesh still share the same Cloudflare Worker and the same HMAC key, which is compiled into the APK at build time (`UMRAH_MESH_BRIDGE_KEY`). That key can be extracted from the APK; this was already on the open list (“move the key server-side / rotate”). **11.4.2 does not deploy a Worker change and does not rotate the key.** Hajj now refuses to offer RoamMesh public Nearby frames to the bridge, which reduces wasted quota. A Worker-side drop for those frames exists in the RoamMesh worker source but is **not deployed**. The shared free-tier quota remains until a later, separately approved Worker update.

Tests: `__tests__/v1142Security.test.ts` plus updates in `__tests__/hotfixFlows.test.ts` and `__tests__/foreignContacts.test.ts`.
