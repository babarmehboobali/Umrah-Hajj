# Hajj & Umrah Offline Chat 11.6.0 (versionCode 24) — People nearby across SmartPath apps (t470u)

Rebuilt 11.6.0 on top of vc23 (all vc23 content kept). Not published.

## New: People nearby (Friends → People nearby)
- Lists everyone close by running a SmartPath app: this app or RoamMesh. Each row: guest name, app badge (Hajj & Umrah / RoamMesh), signal (direct / N hops), **Add**.
- Add sends the existing signed friend packet (HUR_FR1, Ed25519 profile QR) to that phone's rotating anonymous id. Accept / Decline / Block in Friends and Requests. On accept the ack goes back the same way; a requester only accepts an ack from a phone it asked.
- Friends who are not in your group (e.g. RoamMesh users) open the new private friend chat: X25519 + ChaCha20-Poly1305, phone to phone over nearby radio.
- "Show me to people nearby" switch (default on). Off = no presence, no requests, nothing decrypted on the public channel (frames are only relayed, as before).
- Limits: 1 request per person per minute, 10 per 10 min out; 3 per sender / 20 total per 10 min in. Public ingress guard per neighbour link.

## Shared SmartPath design (same as RoamMesh 1.1.2)
- Radio IDs unchanged (both apps already share them): Nearby Connections service id `com.smartpathapps.umrahoffline.mesh`, BLE service UUID 7A4F0001-…; local Wi-Fi uses the same frames.
- Shared public channel: wire-v2 frame on channel `chat`, sealed with the well-known key SHA-256("roammesh-public-nearby-v1") (label kept for backward compatibility). Never sent to or accepted from the internet bridge; TTL ≤ 3 (presence TTL 1).
- Bodies: presence `{pub:1, here:1, nick, ts, pv:1, app:'hu'|'rm'}`; request/ack `{pub:1, fr:'req'|'ack', to, pkt, ts}`; friend DM `{pub:1, fdm:1, to, from, fm, id, ts, s:{v,n,c,m}}`.
- Groups stay separate: group keys and group frames are untouched; RoamMesh public-room text is not shown in this app.

## Files
src/features/nearby/* (policy, store, service, friends), app/(modals)/people-nearby.tsx, app/(modals)/friend-chat.tsx, P2PMeshBridge public-channel hooks, v116 i18n (26 locales, machine-translated), __tests__/peopleNearbyFriends.test.ts.

## Linked networks in People nearby (t476u / t477u)
- People nearby also lists people from the linked networks the app already supports (src/interop): BitChat-protocol apps (BitChat, Zemzeme, airhop, BitChat relay boxes) over our clean-room BitChat adapter (written from the public-domain spec, no GPL code), and Nostr / other internet links where configured. Each row says "via <network>" plus direct / relayed by our mesh / over the internet.
- View only: these adapters carry PUBLIC traffic only (no BitChat Noise DMs, no NIP-17), so there is no Add / friend request for them (DM_CAPABLE_NETWORKS = []). Never auto-friended, never auto-joined to a group or public room. Long-press hides a person.
- Relay to extend range: with Linked networks on (and its relay/tunnel switch on), their signed public packets heard on radio are re-broadcast on their radio with TTL−1, original signature, shared dedup, max 60/min (burst 10). Tunnelling over our mesh is unchanged.
- We announce as a third-party compatible gateway ("roam-xxxx" / "umrah-xxxx"), never as BitChat.
- Defaults: Linked networks already default ON for adults (existing, tested behaviour); (this app has no Kid mode; RoamMesh forces them OFF in Kid mode). When off, People nearby shows a prompt with a "Turn on linked networks" button (adults only).
