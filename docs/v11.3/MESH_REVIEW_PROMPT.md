# Mesh hardening review — Hajj & Umrah Offline Chat (v11.3.0)

You are reviewing the offline mesh of a production React Native app (Expo SDK 58, RN 0.88, Hermes, TypeScript,
native Kotlin/Swift module) used by pilgrims at Hajj/Umrah. Goal: stronger, more reliable networking.
Please give **concrete, implementable** improvements (algorithms, constants, data structures, protocol changes),
each with: expected benefit, risk, and how to test it in a Jest simulation without real phones. Rank by
benefit/risk. Be specific to the numbers below; point out anything that looks wrong.

## Environment
- Phones: Android 10–16 (most), iOS 16+. No SIM/internet for many users. Extreme density: Masjid al-Haram /
  Mina / Arafat with 1–3 million people, tens of thousands running phones within BLE range of each other.
- Group sizes: families 3–10, tour groups up to ~200. One phone can be in up to 20 groups.

## Transports
- BLE: advertising beacons (compact 20-byte payload: sender id, battery, SOS/stillness flags, gate id) + GATT
  links for frames. A phone keeps ~5–8 GATT links at a time.
- Android Nearby Connections (Wi-Fi Direct/Bluetooth), Wi-Fi Aware (max-range mode only), LAN UDP broadcast on
  shared Wi-Fi (up to 64 peers), iOS Multipeer.
- "Live" side channel (Nearby/LAN/Multipeer only, never BLE GATT): near-live walkie segments (800 ms Opus) and
  1:1 in-app calls (600 ms segments, 3-segment backlog cap, keep-alive 2.5 s, link-drop 9 s).
- Internet bridge (optional): any group member with internet uploads/downloads sealed frames to a Cloudflare
  Worker (WebSocket + HTTP fallback); frames are re-injected into the local mesh. Can use cellular (setting).
- Planned: SMS fallback (system composer intent with a compact signed text for SOS/location, user taps send),
  share-sheet deep link fallback, Meshtastic/LoRa via BLE companion device (feature-flagged, later).

## Frames, security, routing
- Wire v2 frame: id (nonce hex), sender memberId, channel, sealed envelope (group key, AEAD) + Ed25519 signature.
  Private 1:1 messages are additionally X25519 end-to-end.
- Flooding with TTL: default 4, SOS 6, beacon relay 2, max 6.
- Dedup: SeenCache of frame ids (8,000 entries, 30 min) and message ids (2,000 entries, 6 h).
- Channel priority: 0 = SOS (always relayed, never budget-limited), 1 = chat/acks/roll-call/beacons,
  2–3 = voice, photos, typing, avatars.
- Battery tiers for relaying: <30 % "low" relays priority ≤1 only; <15 % "critical" relays only SOS + acks
  (or ≤1 if an SOS is active). v11.3 battery saver: 4 s beacons under 20 % or when still (not during SOS/alarms).
- Relay budget: 40 own-group relays per 10 s sliding window (SOS exempt).
- Dense-crowd relay plan: neighbour estimate from a bounded LRU crowd tracker (1,000 peers, 60 s TTL). Sparse
  (≤6 neighbours) relays reliably; dense: relay probability falls with neighbour count, random jitter
  (own group ≤160 ms, foreign ≤360 ms) and cancellation when ≥N copies with lower TTL are overheard.
- Community relay (default on): phones also relay other groups' sealed frames (≤16 KB ciphertext, ±24 h skew),
  yielding to own-group traffic.
- Beacon relay: a member's beacon re-broadcast at most every 10 s (SOS every 3 s), only if heard directly in
  the last 15 s.
- Store-and-forward: DTN cache of up to 60 frames for 20 min, flushed to newly met phones (15 s cooldown).
- Outbox with ACKs: retry every 15 s; expiry chat 4 h, voice/photo 10 min; max 120 items, max 3 voice; SOS
  repeats every 10 s until acked by all, then 60 s.
- Duty cycle: 1 s beacons (high alert), 4 s eco when everyone is close and still, "max range" opt-in.

## What I want from you
1. Delivery reliability (unicast and group) in sparse and dense meshes; ACK strategy; outbox retry/backoff.
2. Range and multi-hop: TTL policy, adaptive TTL, gossip vs. flooding, link selection, beacon design.
3. Dense crowds of 1M+: broadcast-storm control, fairness between groups, CPU/memory bounds, dedup sizing.
4. Battery: duty cycles, scan windows, Android background limits.
5. Store-and-forward: what to cache, how long, epidemic vs. spray-and-wait, cache eviction by priority.
6. Reconnection: link churn, peer rediscovery, GATT connection management, Nearby reconnect, iOS background.
7. Fallbacks: SMS, internet bridge, LoRa/Meshtastic, interop with BitChat/Briar/Reticulum (what is realistic).
8. Anything that could make the app hang, leak memory or crash under load.

Answer in Markdown, max ~1,500 words, with a ranked table at the end:
`| # | Change | Area | Benefit | Risk | Test idea |`.
