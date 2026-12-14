# Hajj & Umrah Offline Chat 11.8.0 (versionCode 27)

## Security
- Friend DMs: forward-secret X3DH-style handshake + Double Ratchet (fdm v3), bound to userId + Ed25519 identity (AD = canonical binding). Only between two upgraded phones; negotiated with a sealed capability advert (`cs`). The lower userId initiates.
- Dual-open migration: old (previous release) phones keep working in the legacy v2 format. A genuine legacy frame without an advert downgrades that friend and re-seals the outbox. An unopenable v3 frame triggers a reset receipt (`rs:1`) → the sender drops the session and re-sends. Replays are deduped by envelope digest.
- memberId KDF fix: the legacy key opens with (tm ?? my memberId) × (fm, stored memberId) and corrects a stale stored memberId.
- Encrypted local DB: SQLCipher via expo-sqlite `useSQLCipher`. A random 256-bit key lives in Android Keystore (SecureStore). All zustand stores, DTN queue and roster identity are migrated from AsyncStorage on first read (verify, then delete the plain copy). A wrong key → new DB file; the old one is kept. If SQLCipher is missing → falls back to AsyncStorage.
- android:allowBackup=false (the Keystore key cannot be restored on another phone).
- Safety number (6×5 digits) on the friend-chat lock icon.

## Chat parity (friends)
- Reply (quote), reactions, edit (15 min), delete for everyone (24 h); author-only, enforced on the receiver. Legacy friends get replies as a quoted line.

## Field modules (pure libraries + tests, UI later)
- Signed broadcasts / incidents / offline map-pack verification, Morse SOS timings, SOS SMS text + smsto: URI (opens the SMS app, never sends), battery beacons. Hajj agency channels (leader-only announcements and waypoints, 250 members), canned phrases en/ar/ur, range quality.
- Bulk media resume protocol (missing chunks) — logic only, not yet wired to the engine.

## UI fix
- Chats empty state: the hero no longer overlaps "Requests from linked networks" on small phones or with large text. It is now a top-aligned ScrollView with a 24dp gap (shared chatsEmptyLayout module + tests).

## Deferred
- Nostr 0xchat DM UI/relay subscription (NIP-17/44/59 crypto already exists and is tested), media file encryption, wiring of bulk resume, Wi-Fi Direct streamer and Meshtastic Kotlin bridge (duplicates of existing transports).
