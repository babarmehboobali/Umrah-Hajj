# Linked networks (foreign-mesh interop) — design, protocol findings, legal review

Branch `feat/ble-interop` (from v11.3 `dc70043`). Status on 2026-11-24 (PKT): **code + unit tests only. Nothing here
has been tested on a phone, against a real BitChat/Samiz/Meshtastic/MeshCore device, or against live Telegram /
Matrix / e-mail / Briar services.** Every network is behind its own flag and **defaults OFF**.

## 0. Summary

| Link | Kind | Implemented (TS, tested) | Blocked on |
|---|---|---|---|
| BitChat (and every BitChat-protocol app: Zemzeme, airhop, bitchat-linux/desktop/flutter, ESP32 relays…) | BLE mesh | packet codec, signatures, fragmentation, announce, adapter, gateway, tunnel channel | native 2nd GATT profile (§7), device test |
| Nostr over BLE (NIP-BE; Samiz) | BLE | zlib/chunk codec, message parser, role rule, public-note intake | native 2nd GATT profile, device test with Samiz |
| Meshtastic | LoRa companion radio over BLE | ToRadio/FromRadio codec (hand-written), stream framing | native BLE central for radio, real radio, legal band check |
| MeshCore | LoRa companion radio over BLE | companion-protocol frames (doc examples as vectors) | same |
| Telegram | internet bridge (Worker) | Bot API request/update helpers, app↔Worker protocol | Worker patch deploy + bot token (owner) |
| Nostr relays | internet (phone-direct wss) | NIP-01 events, NIP-44 v2 (official vectors), NIP-17 gift wrap, relay client | relay choice + key storage wiring |
| Matrix / Element | internet bridge | send + /sync parsing | homeserver bot account |
| Delta Chat / e-mail | internet bridge | RFC 5322 + `Chat-Version` builder, inbound parser | Email Routing domain + verified addresses |
| Briar | internet bridge to a user-run `briar-headless` | REST send + WS event parse | a host running briar-headless + tunnel |
| **Failover router** | all | health, circuit breaker, ordered failover, SOS fan-out, cross-route dedup, SMS impossible | wiring into the send path (after device tests) |

Tests: 52 suites / 516 tests green (`npx jest --maxWorkers=2`), `tsc --noEmit` clean.

## 1. BitChat protocol facts (verified)

Source: `permissionlesstech/bitchat` (iOS, **Unlicense / public domain**) @ `04995f68e470a18d1fc99f86fa326c2a87bab4f2`,
whitepaper v2.0, `docs/courier-test-vectors.json`. `bitchat-android` @ `cc1fb178` is **GPL-3.0 — read for behaviour
only, no code copied**.

- Service `F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C` (testnet `…4B5A`), characteristic `A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D`.
- Header v1 14 B: version, type, ttl, timestamp ms (BE64), flags, payloadLen16. v2 16 B (len32).
  Then sender(8), [recipient(8)], [v2 route: count + 8·n], [original size if compressed], payload, [Ed25519 sig 64].
- Flags: 0x01 recipient, 0x02 signature, 0x04 compressed, 0x08 route, 0x10 RSR.
- Types used by us: 0x01 announce, 0x02 public message, 0x20 fragment. Ignored: Noise (0x10/0x11), courier, files, etc.
- TTL: originate 7; relays clamp (dense graph ≥6 links → 5). Dedup LRU 1000 / 5 min.
- Signature pre-image: packet re-encoded with ttl=0, RSR cleared, no signature, PKCS#7-padded to 256/512/1024/2048.
- Compression: Apple `COMPRESSION_ZLIB` = raw DEFLATE (we decode with our own bounded inflater; we never compress).
- Fragment: fragmentID(8) idx(2) total(2) origType(1) + chunk of the full packet; chunk 469; ≤256 fragments; 30 s.
- Announce TLV: 0x01 nick, 0x02 Noise X25519 key, 0x03 Ed25519 key, 0x04 neighbours, 0x05 caps, 0x06 geohash.
  peerID = SHA-256(noise key)[0..8].
- Public messages are **plaintext + signed**; private messages are Noise XX — we never touch those.
- Golden vectors from the iOS repo pass byte-for-byte (`__tests__/interopBitchat.test.ts`).

## 2. Gateway design (all adapters follow it)

1. **Only public traffic crosses.** We translate public broadcasts; our group/private content never leaves our sealing
   except where the user explicitly mirrors a group to an internet bridge (labelled, per group, per network).
2. **Never weaken our encryption.** Foreign packets travel through our mesh *inside* our normal sealed envelope on a new
   `'interop'` channel (lowest priority, relayed only by phones that understand it; old phones drop it).
3. **Separate identity** per foreign network (gateway BitChat key, gateway Nostr key), never the user's profile key.
4. **TTL / hop budget only decreases**; `hl` = foreign TTL − 1; re-emitted with min(hl, 7).
5. **Dedup** both directions (2000 ids / 5 min) + an "injected" set; **loop prevention** via gateway list `gw` (≤16).
6. **Rate limits** (token buckets): per foreign sender 3 burst / 6 per min; global 10 / 40 per min; announces 1 / 2 per min.
7. **Verification:** BitChat public messages need a valid Ed25519 signature from a verified announce; Nostr events need
   a valid id + BIP-340 signature. Unsigned/forged → dropped.
8. **Sanitising:** control, bidi and zero-width characters stripped; 500-char cap; shown with a "via <network>" label.
9. **Feature flags:** master switch + one per network, all default OFF (`src/interop/flags.ts`), persisted defensively.

## 3. Failover router (`src/interop/router/LinkRouter.ts`)

- Order: **own mesh → BitChat → NIP-BE → Meshtastic → MeshCore → Telegram → Nostr → Matrix → Delta Chat → Briar.**
- Normal message: first eligible (available + breaker not open) route; on error or timeout (8 s) try the next.
- Circuit breaker per route: 3 consecutive failures → open for 15 s, doubling to 10 min max → half-open (one trial)
  → closed on success. Health exposed: available, state, lastSuccess, lastError, errorCount.
- **SOS fans out to every healthy route in parallel.**
- Cross-route dedup by message id (30 min, 5000 ids); our own sends are pre-marked so echoes are not shown twice.
- **SMS is not a route type**; the constructor rejects unknown ids. SMS stays a user-confirmed composer action only.
- Tests: failover on error/timeout, unavailable routes skipped, breaker open/backoff/cap/half-open/recovery,
  single half-open trial, SOS fan-out, dedup + expiry + bound.

## 4. Candidate review, licence compatibility and verdicts

Rule: GPL/AGPL code is never copied; we implement from published specs (clean-room) and record sources. Names are used
as factual "works with" text only — no logos or branding (trademark note shown in the screen).

| Candidate | Licence (verified) | Our approach | Verdict |
|---|---|---|---|
| BitChat iOS | Unlicense | spec + vectors (code is PD) | **Implemented** |
| bitchat-android | GPL-3.0 | behaviour reference only | n/a |
| Zemzeme (whisperbit-labs) | MIT; **same UUIDs `F47B5E2D…`/`A1B2C3D4…` verified in `AppConstants.kt` @ 0233c6fe** | covered by BitChat adapter | **Covered** |
| Samiz / NIP-BE | MIT (Samiz) / NIPs (public) | clean-room from BE.md + Samiz behaviour | **Implemented** (draft spec) |
| Meshtastic | protobufs GPL-3.0 | field numbers as facts, own codec; public client-API docs | **Implemented** |
| MeshCore | MIT | companion_protocol.md | **Implemented** |
| Nostr NIP-01/44/17 | public specs; vectors from paulmillr/nip44 | @noble primitives | **Implemented** |
| Telegram / Matrix / Delta Chat | public APIs/specs | Worker-side helpers | **Implemented (bridge, not deployed)** |
| Briar | GPL-3.0 | HTTP to separate `briar-headless` process only | **Gateway implemented**; direct BLE excluded |
| Berty / weshnet | Apache-2.0 OR MIT | would need Go core via gomobile + native rebuild; no public broadcast | **Deferred** |
| Reticulum (RNS) / Sideband / Ratspeak | **"Reticulum License"** (MIT-like + field-of-use bans: no harm systems, no AI-training use) | not OSI; spec-only work possible | **Deferred** (licence review by owner; needs RNS/LXMF stack) |
| Columba | MPL-2.0 (BLE Reticulum, `37145b00-…`) | — | **Deferred** with Reticulum |
| reticulum-meshchat | MIT (depends on RNS) | — | **Deferred** |
| Knit | GPL-3.0, no standalone spec | — | **Excluded** until a spec exists |
| qaul.net | AGPL-3.0, beta, own BLE protocol, no spec doc | — | **Excluded** for now |
| Offline Protocol SDK | AGPL-3.0 (`Offline-Protocol/offline-protocol-sdk`, 161★) | — | **Excluded** (AGPL, SDK not a public network) |
| Berkanan SDK | **MIT** (Claude said "no licence" — wrong; `LICENSE.md` MIT, 2019-2020); service `BE92D831-6750-4EBF-B83F-E42801AB1A13`; protobuf `Message`/`PublicMessage`; last push 2020-03-06; iOS-only apps | cheap with our protobuf codec, but no Android users and the shipped Berkanan Messenger app's UUIDs are unverified | **Deferred** (verify app UUIDs on an iPhone first) |
| Meshenger | GPL-3.0, LAN/WebRTC, not BLE | — | **Excluded** (not a BLE mesh) |
| Tox (c-toxcore) | GPL-3.0, internet DHT | — | **Excluded** (not offline/BLE) |
| OEPB IETF draft (`draft-sharma-oepb-01`, `-binding-ble-01`, 2026-09-30) | IETF Trust (implementable); service `4F455042-0001-4F45-5042-4D4553480000`, RX char `…0002…` | has a full test vector (App. A.2) | **Deferred — not mature:** individual Experimental draft, single author, "no independent implementations", no user base. Its anti-flooding ideas (Trickle) are noted for our own mesh. |
| Closed apps: Bridgefy, FireChat, OEM share (Oppo/OnePlus/Xiaomi/Samsung/Huawei), AirDrop/Find My, WhatsApp/Signal/Messenger, Zello | proprietary | — | **Excluded:** no published protocol; reverse engineering breaches ToS/Play policy |

**Source note:** the Zemzeme, Columba, Ratspeak, Reticulum MeshChat, Samiz/NIP-BE, Fernweh/Offline Protocol SDK,
Berkanan, Meshenger, Tox, Knit, qaul and OEPB rows were a **Claude suggestion, verified on 2026-11-24** against the
repos/datatracker (Claude's raw answer: `claude-ble-apps-suggestion.md`, treated as unverified input). Corrections to
Claude: Berkanan *does* have an MIT licence file; Columba is MPL-2.0 (not MIT) with 1318★ (not ~686); NIP-BE's wire
format in Samiz differs from the spec prose (1-byte index, last byte = total, zlib not raw deflate).

## 5. GitHub findings (stars / last push as of 2026-11-24)

| Repo | ★ | Last push | Licence | Transport | Published protocol | Users | Link feasibility |
|---|---|---|---|---|---|---|---|
| permissionlesstech/bitchat | 37203 | 2026-11-11 | Unlicense | BLE mesh + Nostr | yes (whitepaper, vectors) | 1M+ Play | **done (codec)** |
| permissionlesstech/bitchat-android | 8019 | — | GPL-3.0 | BLE | via iOS spec | — | same protocol |
| whisperbit-labs/zemzeme-android | 209 | 2026-11-22 | MIT | BLE (BitChat UUIDs) + internet | BitChat | small | **covered** |
| areebahmeddd/airhop | 31 | — | MIT | BitChat BLE wire | BitChat | small | covered |
| bitleproject/bitle | 316 | — | MIT | ESP32 BitChat relay | BitChat | hw | covered |
| bitchatz/bitchatz-cpp · jfrader/bitchat-linux · felixda9/bitchat-desktop · ebwood/bitchat-flutter · quiint/expo-bitchat | 83/8/2/4/33 | — | Unlicense/MIT | BitChat BLE | BitChat | small | covered |
| Spl0itable/NYM | 83 | — | AGPL | BitChat-compatible | BitChat | small | covered (no code use) |
| KoalaSat/samiz | 80 | 2025-08-11 | MIT | NIP-BE BLE | NIP-BE draft | small | **done (codec)** |
| nostr-protocol/nips | 3151 | 2026-11-16 | — | spec | yes | Nostr ecosystem | done (NIP-01/44/17/BE) |
| meshtastic/protobufs · Meshtastic-Android | — / 1948 | — | GPL-3.0 | LoRa via BLE | client API docs | 500K+ | **done (own codec)** |
| meshcore-dev/MeshCore | 4141 | — | MIT | LoRa via BLE | companion_protocol.md | 100K+ | **done** |
| berty/berty · berty/weshnet | 9367 / 259 | — | Apache-2.0/MIT | BLE/mDNS/IPFS | protocol docs | small | deferred (native Go core) |
| briar/briar (mirror) | 724 | — | GPL-3.0 | BT Classic/Wi-Fi/Tor | yes (BTP/BSP) | 1M+ | gateway only |
| markqvist/Reticulum · Sideband | 7772 / 1931 | 2026-11-20 | Reticulum License | LoRa/TCP/BLE | yes | F-Droid | deferred |
| torlando-tech/columba · ble-reticulum | 1318 / 63 | 2026-11-24 | MPL-2.0 / MIT | BLE Reticulum | spec v2.2 | GitHub | deferred |
| liamcottle/reticulum-meshchat | 1336 | 2026-11-11 | MIT | Reticulum | via RNS | desktop | deferred |
| ratspeak/ratspeak | 230 | 2026-11-20 | Reticulum License | Reticulum | via RNS | small | deferred |
| getknit/knit | 197 | 2026-11-24 | GPL-3.0 | Wi-Fi Aware + BLE | no standalone spec | small | excluded |
| qaul/qaul.net | 738 | 2026-11-23 | AGPL-3.0 | BLE/LAN/internet | partial | beta | excluded |
| Offline-Protocol/offline-protocol-sdk | 161 | 2026-11-24 | AGPL-3.0 | BLE/Wi-Fi SDK | SDK | — | excluded |
| zssz/BerkananSDK | 218 | 2020-03-06 | MIT | BLE (iOS) | code-level | iOS only | deferred |
| meshenger-app/meshenger-android | 974 | 2026-09-21 | GPL-3.0 | LAN WebRTC | — | — | excluded |
| TokTok/c-toxcore | 2713 | 2026-11-24 | GPL-3.0 | internet DHT | yes | — | excluded |
| MeshLive/meshlive-android | 370 | — | GPL-3.0 | BLE | docs | private only | deferred |
| GigaProjects/meshtastic-bitchat-bridge | 41 | — | none | LoRa↔BitChat | — | — | idea only (no licence) |

**Ranked shortlist:** 1) BitChat family (largest offline user base, PD spec, vectors) 2) Meshtastic 3) MeshCore
4) Telegram bridge (reach) 5) Nostr relays 6) NIP-BE (cheap, tiny user base) 7) Matrix 8) Delta Chat 9) Briar gateway.

## 6. Internet bridges

App → Worker: `POST /v1/links/{net}/send` signed with the existing `/v1` HMAC scheme (`x-umb-*` headers);
`GET /v1/links/inbox?mirror=&after=` for inbound. A *mirror id* is a per-group capability derived on the phone from the
group key, so only members can read/post it. Third-party tokens are Worker secrets only
(`docs/interop/worker/SECRETS.example.md`). The Worker change is a **patch only, not applied, not deployed**:
`docs/interop/worker/umrah-mesh-bridge-links.patch` (adds `src/links.js`, `src/links-protocol.js`, `LinkInbox` DO,
cron poll for Matrix/Briar, Email Routing handler, Telegram webhook with `secret_token`; `git apply --check` OK;
`node --test` 15/15 incl. existing worker tests in a scratch copy).

- 6.1 Telegram: `sendMessage`; inbound via webhook, header `X-Telegram-Bot-Api-Secret-Token` compared constant-time.
- 6.2 Nostr: phone-direct `wss://` only; public notes kind 1; private = NIP-17 gift wrap (kind 14 → 13 → 1059, NIP-44).
- 6.3 Matrix: `PUT …/rooms/{room}/send/m.room.message/{txnId}` (txnId = our msgId → idempotent); `/sync` polling by cron,
  first sync only stores the cursor (no history flood).
- 6.7 Delta Chat/e-mail: `Chat-Version: 1.0` plain text via Cloudflare `send_email` (verified destinations only);
  inbound via Email Routing; text/plain only; Autocrypt/SMTP/IMAP to arbitrary providers not implemented.
- 6.8 Briar: user-run `briar-headless` (GPL, separate process) behind a Cloudflare Tunnel; we only speak its documented
  REST (`POST /v1/messages/{contactId}`) and poll `GET /v1/messages/{contactId}`.

**Privacy:** anything mirrored to an internet bridge leaves our end-to-end encryption; the screen says so.

## 7. Native integration plan (needs a rebuild — not done)

`modules/umrah-p2p-bridge` hard-codes our service `7A4F0001-…`/char `7A4F0002-…` (UmrahP2PBridgeModule.kt 44-46) and
exposes no JS API for a second profile, so `src/interop/nativeLink.ts` is a stub (`available=false`).
Plan: `startForeignProfile({serviceUuid, charUuids, roles})`, `writeForeign(peer, bytes)`, `onForeignNotify`, MTU 512;
BitChat: peripheral + central, write-without-response + notify; NIP-BE: advertise service data (16-byte id) and pick
role by id, **note 0x180F = SIG Battery Service collision** (filter by service data); Meshtastic/MeshCore: central only,
user-initiated pairing. Use Android multiple advertising sets (API 26+) because several 128-bit UUIDs do not fit one
legacy advertisement. Duty-cycle the foreign profile below our own mesh.

## 8. Play policy and KSA radio rules

- Play: no impersonation (plain names, no logos, "no affiliation" note); Nearby/Bluetooth permissions already declared
  for our mesh — the foreign profile uses the same; SMS permission NOT requested (SMS never automatic).
- KSA: BLE 2.4 GHz is licence-exempt short-range use. LoRa radios must be set to a band permitted by CST's
  short-range-device rules (LoRa Alliance regional parameters list KSA under EU863-870) — **the owner must verify the
  current CST SRD table before advertising LoRa use; the app never changes a radio's region**.

## 9. Accounts and tokens the owner must provide (none are in git)

| Network | Needed |
|---|---|
| Telegram | bot from @BotFather (token), the chat id(s), a random webhook secret |
| Matrix | bot account on a homeserver, access token, bot user id, room id(s) |
| Delta Chat / e-mail | a domain on Cloudflare Email Routing, a sender address, each family address verified |
| Briar | a machine running `briar-headless`, its token, a Cloudflare Tunnel hostname, the gateway added as a Briar contact |
| Nostr | nothing (keys generated on device); choose 2-3 public relays |
| Worker | approval to apply the patch and `wrangler deploy` |
| BitChat / NIP-BE / Meshtastic / MeshCore | a native build with §7, and test devices (BitChat phone, Samiz phone, a Meshtastic and a MeshCore radio) |

## 10. Honest status

Unit-tested against real vectors where they exist (BitChat golden vectors, NIP-44 official vectors, BIP-340 vector 0,
MeshCore doc examples, Briar README event, zlib interop with node). **Not device-tested. Not deployed.** Do not claim
interoperability until each link has been tested against the real app/radio.

## t238u — "add every legally safe link in one go", ranked by Play installs

Linked-network list and the failover router are now ordered by Google Play installs of each network's main app,
top to least (own offline mesh always first): **Telegram 1B+ → BitChat 1M+ (incl. Zemzeme/OpenChat forks) → Briar 1M+
→ Element/Matrix 1M+ → Delta Chat 1M+ → Meshtastic 500K+ → Nostr/Amethyst 100K+ → MeshCore 100K+ → NIP-BE/Samiz**.
Everything stays OFF by default; SOS still fans out to all healthy routes; no SMS route; bridges need the Worker +
accounts before they do anything. Code: `src/interop/flags.ts` (`LINKED_NETWORKS`, `NETWORK_INSTALLS`),
`src/interop/router/LinkRouter.ts` (`FALLBACK_ORDER`).

### New names from docs/v11.3/ble-apps-ask/* (perplexity, grok, gemini, chatgpt, claude) — decisions

Rule: add an adapter only with (a) a documented open protocol, (b) a permissive/compatible licence (no GPL/AGPL code
copied — clean-room only), and (c) a real install base. Otherwise skip, with the reason.

| Candidate | Licence | Why skipped (or covered) |
|---|---|---|
| Zemzeme, OpenChat, airhop, bitchat-linux/flutter/desktop, ESP32 relays | MIT / various | **Covered** by the BitChat adapter (same UUIDs/protocol) — no separate code |
| OpenChat (wolfqing) | MIT | Clean-room BitChat impl → same protocol → **covered** by BitChat adapter |
| Knit (app.getknit.knit) | **GPL-3.0-or-later** | Skip: GPL (clean-room only, and no stable published wire spec); ~100+ installs. Reachable indirectly via its Meshtastic LoRa path |
| qaul.net | **AGPL-3.0** | Skip: AGPL; libp2p-based, BLE format only in source; beta, small base |
| OSHI | MIT | Skip for now: documented protocol but **no real install base** (unverified package, small). Revisit if it grows |
| Meshtrike | Apache-2.0 | Skip for now: permissive + documented, but **sideload-only, very few users**. Easiest to add later if adoption grows |
| Manyverse / Secure Scuttlebutt | MPL-2.0 | Skip: SSB is store-and-forward social replication, **not real-time BLE chat**; app discontinued/archived |
| Berty, Jami, Tox, Session, Briar-fork demos | GPL/varies | Skip: GPL/AGPL or no BLE-mesh relay with a documented wire format + install base |
| Berkanan SDK / Messenger | MIT | **Deferred**: cheap with our protobuf codec, but iOS-only, no Android users; verify shipped-app UUIDs on an iPhone first |
| OEPB IETF draft | IETF Trust | **Deferred — not mature**: single-author Experimental draft, no independent implementations, no user base |
| Reticulum / LXMF / Sideband / Nomad / MeshChat | MIT-ish (review) | On hold for the user's licence review (per standing note) |
| Dozens of 1–few-user GitHub demos (TrailTalk, NearTalk, ShadowMesh, PhantomMesh, MeshXi, NonNet, offChat, …) | mixed | Skip: no real install base and/or no documented protocol |

Net: the shipped set is the **9 networks above**. The AI-suggested new names are either already covered by the
BitChat adapter, GPL/AGPL (clean-room blocked), or lack a real install base, so none add a new adapter this build.
