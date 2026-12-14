# Play Data Safety — Hajj & Umrah Offline Chat 11.4.1

Factual basis: app is offline-first; mesh chat is end-to-end encrypted phone-to-phone. An OPTIONAL
internet relay (Cloudflare Worker bridge) stores relayed message frames for 24h (72h for SOS), then
auto-deletes. It never logs message text; IPs are used only for short-term rate limiting and not
stored. AdMob serves ads. Links: https://smartpathapps.com/hajj-umrah-offline-chat/privacy/ ,
/delete-data/ , /terms/ , /support/

## Data collected / shared
| Data type | Collected | Shared | Purpose | Notes |
|---|---|---|---|---|
| Messages (other in-app messages) | Yes (only if the optional relay is used) | Yes (to our relay server) | App functionality | Encrypted in transit; optional; auto-deleted within 72h. E2E on the mesh; the relay carries frames for off-radar delivery. |
| App activity (in-app actions) | No | No | — | Stays on device. |
| Device or other IDs | Yes | Yes (AdMob) | Advertising | Advertising ID via AdMob. |
| IP address | Used transiently | No | Fraud prevention, security | Rate-limiting only; not stored. |
| Location (approximate/precise) | Only within SOS/radar payloads sent to your own group over the mesh | No (not sent to our servers) | App functionality (SOS, radar, "take me back") | Shared peer-to-peer with your group, not uploaded to us. Declare precise location as used for app functionality. |
| Financial info / contacts / photos / health | No | No | — | Medical note is shared with your group only if you switch it on; stays on the mesh. |

## Security practices
- Data encrypted in transit (TLS for the relay; E2E for mesh chat).
- Users can request deletion: https://smartpathapps.com/hajj-umrah-offline-chat/delete-data/
- Ads suppressed on SOS and prayer/ritual screens.

## For the Play Console bot
- Confirm the "Messages" declaration (collected + shared, encrypted in transit, optional, deleted ≤72h).
- Advertising ID (AdMob) declared for ads.
- SOS sends location **peer-to-peer only** (not to our servers) — declare location under app functionality, not "shared with third parties".
