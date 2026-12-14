# Hajj & Umrah Offline Chat — Play Store screenshot plan (11.4.1)

8 portrait shots, **1080×2400 PNG**, no AdMob frame, realistic data, no mockups and no
"best/#1" claims. Capture on the user's MacBook Android emulator (the box has no KVM, so real
screenshots can't be taken here).

## Build a screenshots variant (ads hidden + one seeded request)
Build the APK with the demo flag so ads are hidden and the BitChat request (shot 6) is pre-seeded:

```bash
EXPO_PUBLIC_UMRAH_DEMO=1 UMRAH_ADS=test bash scripts/build-release.sh qa
```
The flag is inlined at build time; in the normal test APK and the production AAB it is unset, so
`DEMO_ENABLED` is `false` and `src/dev/demoSeed.ts` is a no-op (no ads hidden, nothing seeded).
If you prefer not to rebuild, install the shipped test-ads APK and clip the ad frame — but then
seed shot 6 by sending a message from a second BitChat phone.

## Deep links
Routes are opened with expo-router deep links. **Route groups in parentheses are NOT in the URL.**
Scheme: `umrahoffline`. Example: `adb shell am start -a android.intent.action.VIEW -d "umrahoffline:///tawaf"`

| # | Screen | Route / deep link | Data needed |
|---|--------|-------------------|-------------|
| 1 | Group chat with mesh status | `umrahoffline:///thread?id=<groupId>` | Create a group first (see below); send 3–4 messages so the thread + "Connected / N nearby" mesh header show. |
| 2 | Group list | `umrahoffline:///chat` (Chats tab) | The 1–2 groups you created; the new Chats header shows the subtle girih texture. |
| 3 | SOS screen | `umrahoffline:///sos-lost-card` | None — renders the SOS card + "I'm lost / Send SOS" actions. For the alert state, trigger SOS from Radar (`umrahoffline:///radar` → SOS) on a 2nd device, or screenshot the SOS card. |
| 4 | Tawaf counter | `umrahoffline:///tawaf` | None — tap +/− a few times so it reads e.g. "Round 3 of 7". |
| 5 | Hajj/Umrah guide | `umrahoffline:///guide` | None — the guide list renders from bundled content. |
| 6 | BitChat contact request (accept/decline/block) | `umrahoffline:///requests` | Pre-seeded by the demo flag: "anon6987 · via BitChat" pending request with Accept / Decline / Block. |
| 7 | Relay / Linked networks / Maximum range toggles | `umrahoffline:///linked-networks` (relay master + per-network, all ON by default) **and** `umrahoffline:///radio-diagnostics` for the **Maximum range** switch | None — toggles render from defaults. Capture linked-networks for relay+networks; radio-diagnostics for Maximum range. |
| 8 | Islamic theme / splash | Splash shows on cold start (kill + relaunch to catch the Islamic splash); or `umrahoffline:///settings` → Appearance → Theme picker to show the Islamic palettes. | None. |

### Creating a demo group (shots 1 & 2)
The demo seed does **not** fabricate mesh groups (those come from the real engine). Fastest path on
the emulator: open the app → Chats tab → "New group" (floating button) → name it e.g. "Our Hajj
Group" → add it. Repeat once more ("Family — Mina") for the list. Open one group and type 3–4
sample messages ("At Safa now", "Meet by gate 79", "5 min") so the thread and the mesh status
header are populated. Then deep-link or navigate to capture.

## In-app paths (for reference)
- **Requests:** Chats tab → "Requests from linked networks" row (badge), or More → Linked networks → Requests.
- **Linked networks:** More tab → "Linked networks", Settings → "Linked networks", or More → Radio check → Linked networks.
- **Maximum range:** More → Radio check & group chime test → "Maximum range" switch.
