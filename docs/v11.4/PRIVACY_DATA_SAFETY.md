# Privacy & Play Data-safety notes — Hajj & Umrah Offline Chat 11.4.1

Policy pages (built by Smartpathapps.com, **not live yet**), wired into the app at **Settings › About**:
- Privacy: https://smartpathapps.com/hajj-umrah-offline-chat/privacy/
- Terms: https://smartpathapps.com/hajj-umrah-offline-chat/terms/
- Delete my data: https://smartpathapps.com/hajj-umrah-offline-chat/delete-data/
- Support: https://smartpathapps.com/hajj-umrah-offline-chat/support/

## How messages travel
- **Group chats** run over the local mesh (Bluetooth / Wi-Fi / Nearby / LAN) and are **end-to-end encrypted** between group members. They are never sent to the internet bridge.
- **Linked networks** (BitChat and other open networks) are ON by default to extend range (user t258u/t261u). Only **public** messages are relayed through them; these are **not** end-to-end encrypted, by the nature of those open protocols. Users can turn linked networks off anytime in **Settings › Linked networks**, and the onboarding safety step discloses this in one line (`obLinkedDisclosure`).
- Messages from linked networks reach the user only as **contact requests** (Accept / Decline / Block). Background relaying continues regardless, invisibly, to keep the mesh strong — it is independent of accept/decline/block.

## Cloudflare bridge Worker (internet relay) — retention facts
Source of truth: the bridge Worker code. The Worker is **not switched on yet**.
- Relayed **chat** frames: retained **24 hours**, then auto-deleted.
- Relayed **SOS** frames: retained **72 hours**, then auto-deleted.
- **No message payload/text is logged.**
- **IP addresses** are used only for short-term **rate limiting** and are **not stored**.
- Cloudflare keeps its own standard edge request logs (platform-level).
- Everything is **free** (Cloudflare free tier only); if the daily free limit is hit, internet links pause until the next day. Bluetooth/mesh never use the bridge.

## Play Data safety mapping (draft for the listing)
| Data type | Collected | Shared | Purpose | Notes |
|---|---|---|---|---|
| Messages (group) | No (stays on-device/mesh, E2E) | No | App functionality | Not sent to our servers |
| Messages (public, via linked networks) | Transient relay only, not stored by us beyond 24h/72h bridge frames | Relayed to open networks the user enabled | App functionality (range) | User can disable; disclosed in onboarding |
| Approximate location | On-device for mesh/separation only | No | App functionality / safety | Not uploaded |
| Device identifiers (install id, ad id) | Yes (ads) | With AdMob | Ads, analytics | Google UMP consent; G-rated ads; no ads on sacred/SOS screens |
| Crash/diagnostics | Minimal | — | Stability | — |

## Ads & consent
- Google **UMP** consent gathers before any ad request; it **handles "no GDPR message configured" gracefully** (no error, ads simply stay off where consent can't be obtained). The GDPR message will be added in AdMob once the app is published and linked.
- **Remove-ads**: rewarded video grants **+6h** ad-free, stacking to a **24h** cap, enforced in-app (no server verification). Paid IAPs remove ads outright.
- **No ads** on sacred screens (Tawaf/Sa'i counter, du'a, fiqh, Hajj companion) or during SOS.
- The privacy/terms/delete-data/support links are reachable in **Settings › About**; AdMob's consent form will link to the published policy once live.
