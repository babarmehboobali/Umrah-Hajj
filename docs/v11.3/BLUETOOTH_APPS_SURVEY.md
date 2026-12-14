# Which other apps can our offline mesh link to? (v11.3.0 survey)

Date: 24 Nov 2026 (PKT). Scope: every app or system we know of that sends messages without, or partly without, mobile data, plus the main internet messengers. For each one: can our relay mesh link to it, how, at what cost, and are there legal or Play Store risks.

**Honesty note.** This was written from public documentation and project pages as we know them. Nothing here was tested against a real device of the other app. Licences and project status change. Check them again before building any bridge.

## 1. The four ways two apps can be linked

| Link method | What it means | Needs |
|---|---|---|
| **A. Direct BLE interop** | Our phone speaks the other app's Bluetooth protocol, so the two apps talk phone to phone with no internet. | A public protocol spec, and the work of implementing their packet format and encryption next to ours. |
| **B. LoRa radio** | Our phone pairs over BLE or USB with a small LoRa radio (about USD 25–40) that speaks the other network's radio protocol. Range is km, not metres. | A public companion protocol, plus the user buying a radio. |
| **C. Internet gateway** | Any one phone in the mesh that has internet (our *Share my internet* / bridge) forwards chosen messages to the other service's server or API, and back. | A public API or bot interface. Our Cloudflare bridge Worker already exists. The bridge key stays server side. |
| **D. Share sheet only** | The user taps *Share outside the app* and sends a sealed link or plain text through any app on the phone. No automatic two-way link. | Nothing. Shipped in 11.3.0 (signed `umrahoffline://msg` links). |

"Not possible" means closed, no public protocol or API, discontinued, or illegal for our users (for example licensed amateur radio).

## 2. Interoperability table

Effort: S = days, M = 1–3 weeks, L = 1–2 months, XL = a quarter or more.

| # | App / system | Licence | Transport | Public protocol or SDK? | Link method | Effort | Legal / Play policy notes |
|---|---|---|---|---|---|---|---|
| 1 | **Meshtastic** | Open (GPL-3.0 firmware and apps) | LoRa, plus BLE/USB/Wi-Fi to the phone; optional MQTT | Yes. Protobuf "ToRadio/FromRadio" over BLE GATT, documented | **B** (pair with a Meshtastic node) and **C** (their MQTT gateway) | M (text only, one channel); L with channel keys and position | Licence-free ISM bands (EU 868, US 915, KSA rules must be checked: radios must be legally sold/used in Saudi Arabia). Our code would talk to their protocol, not copy GPL code, so our licence is not affected. |
| 2 | **MeshCore** | Open (MIT) | LoRa, companion radio over BLE/USB | Yes. Companion-radio protocol documented | **B** | M | Same radio rules as Meshtastic. Different radio network from Meshtastic, so two bridges if we want both. |
| 3 | **Reticulum (RNS) / Sideband / NomadNet** | Open (Reticulum Licence, MIT-based with use restrictions) | Anything: LoRa (RNode), TCP/UDP, serial, I2P, packet radio | Yes. Fully specified, Python reference; LXMF for messages | **B** (RNode over BLE/USB) or **C** (TCP interface on a gateway) | L (needs LXMF + RNS identity handling, Python reference only) | Read the licence's use restrictions before shipping. |
| 4 | **BitChat** (iOS + Android) | Open (iOS public domain/Unlicense; Android port open source, check its licence) | BLE mesh; Nostr relays when online | Yes. Whitepaper + open code; Noise protocol for private chats | **A** (speak its BLE service and packet format) and **C** (via Nostr) | L for public "#channels"; XL for private Noise chats | No Play issue. Their packets carry TTL 7 store-and-forward like ours. Nostr gateway is easier than BLE interop. |
| 5 | **Briar** | Open (GPL-3.0) | Bluetooth, Wi-Fi LAN, Tor; Briar Mailbox | Yes. Bramble protocols (BTP/BQP/BHP) documented; `briar-headless` REST API | **C** via a gateway running `briar-headless`; **A** only by re-implementing Bramble | M (gateway); XL (direct) | Contacts must be added by QR in person, by design, so a gateway is one "contact" for the group. |
| 6 | **Berty** | Open (Apache-2.0 / MIT) | BLE, Android Nearby, multipeer, IPFS/libp2p | Yes (Wesh protocol, Go core) | **A** only by embedding their Go core; **C** via a Berty node | XL | Large native binary; doubles our attack surface. |
| 7 | **Nostr** (protocol, many apps: Damus, Amethyst, Primal…) | Open protocol | Internet relays (WebSocket) | Yes (NIPs) | **C** | S–M | Public by default. Only forward what the group chooses; encrypt with NIP-44 for DMs. Also reaches BitChat users online. |
| 8 | **Telegram** | Clients open (GPL), server closed | Internet | Yes. Bot API | **C** (bridge posts into a Telegram group via a bot) | S–M | Bot token must live on the bridge only. Telegram ToS allows bots. |
| 9 | **Matrix / Element** | Open (Apache-2.0 / AGPL server) | Internet; federated | Yes. Client-Server API, bridges (mautrix) | **C** | M | Clean, standards-based; group can self-host. |
| 10 | **SMS / satellite SMS** (Android 15+ carrier satellite, T-Mobile/Starlink, Skylo) | System | GSM / satellite | Android intents | **Last resort, SOS only**: the existing SOS fallback opens the SMS app with the text filled in (`sms:` composer intent); the user must confirm and tap Send. Never automatic, never for normal group messages. | done (no change) | **SMS costs the user money, especially roaming in Saudi Arabia** (Mehboob, 24 Nov 2026: "SMS is very expensive"). Play also restricts `SEND_SMS`; the composer intent needs no permission. |
| 11 | **Email (Delta Chat, any mail app)** | Delta Chat open (MPL-2.0) | Internet (email) | Yes (SMTP/IMAP, Autocrypt) | **C** | S–M | Spam/abuse rules on the sending domain. |
| 12 | **Zello** | Closed | Internet push-to-talk | Partial. Channel API for developers (key needed) | **C** for voice/text into a Zello channel | M | Needs a Zello developer agreement; voice transcoding (Opus) on the bridge. |
| 13 | **Meshtastic MQTT / Home Assistant style brokers** | Open | Internet MQTT | Yes | **C** | S (if #1 exists) | Use a private broker; public brokers are readable by anyone. |
| 14 | **Signal** | Open (AGPL) | Internet only | No official bot API; `signal-cli` is unofficial | **C** possible but not recommended | M | Unofficial clients risk account bans; avoid. Share sheet (D) already works. |
| 15 | **WhatsApp** | Closed | Internet only | WhatsApp Business Cloud API (paid, business-verified) | **C** (business number posts into chats) or **D** | M + cost | Meta business verification, template-message rules. D works today. |
| 16 | **Jami** | Open (GPL-3.0) | P2P via OpenDHT; LAN | Yes (daemon API) | **C** via a Jami daemon | L | Low user base among pilgrims. |
| 17 | **Session** | Open (GPL-3.0) | Internet, onion routing | Partial (session.js libraries) | **C** | M–L | Low value for our users. |
| 18 | **Secure Scuttlebutt / Manyverse** | Open (MPL-2.0 / AGPL) | LAN, Bluetooth sync, internet pubs | Yes (SSB protocol) | **C** via an SSB server | L | Project activity has slowed; check status first. |
| 19 | **Cwtch** | Open (MIT/GPL parts) | Tor | Yes | **C** | L | Tor-only; low value here. |
| 20 | **Bridgefy app** | Closed | BLE mesh | SDK exists but is commercial and keyed per app | Not possible (their app only talks to apps under the same SDK key) | — | Commercial licence; 2020 security research found serious flaws (since reworked). |
| 21 | **Bridgefy SDK** (to build our own transport) | Closed, paid | BLE mesh | Yes, commercial | Would replace our transport, not link to anyone | — | Not needed; our mesh already does this. |
| 22 | **FireChat** | Closed | BLE/Wi-Fi mesh | No | Not possible (discontinued ~2018) | — | — |
| 23 | **Serval Mesh** | Open (GPL) | Wi-Fi ad-hoc | Yes (Rhizome/MDP) | Not practical (dormant; ad-hoc Wi-Fi blocked on modern Android) | — | — |
| 24 | **goTenna Mesh / Pro** | Closed | Own radio hardware | Consumer SDK retired; Pro SDK restricted | Not possible for us | — | Hardware no longer sold to consumers. |
| 25 | **Apple Messages via satellite / Emergency SOS via satellite** | Closed | Satellite | No API | Not possible | — | — |
| 26 | **Apple Find My network** | Closed | BLE crowd network | No message API (accessory programme only) | Not possible | — | Abusing it for data (research "Send My") breaks Apple terms. |
| 27 | **AirDrop / Quick Share (Nearby Share)** | Closed | BT + Wi-Fi Direct | System share targets only | **D** (share sheet) | done | Fine. Also how we recommend sharing the app offline (section 4). |
| 28 | **Google Find My Device network** | Closed | BLE crowd network | No message API | Not possible | — | — |
| 29 | **Google Nearby Connections (other apps)** | Closed SDK, free | BT/Wi-Fi | Yes, but each app has its own service ID | Not possible with other apps (we already use it for our own mesh) | — | — |
| 30 | **Samsung / Oppo / OnePlus / Xiaomi / Huawei sharing (Quick Share, O+ Connect, Xiaomi Interconnectivity, Huawei Share)** | Closed | BT/Wi-Fi | Share targets only | **D** | done | No messaging API. |
| 31 | **Huawei / Oppo satellite messaging (BeiDou, Tiantong)** | Closed | Satellite | No API | Not possible (also China-only) | — | — |
| 32 | **Samsung / Pixel satellite SOS and messaging** | Closed | Satellite | No API beyond SMS | Through SMS (#10) where the carrier supports it | S | — |
| 33 | **Garmin inReach / Zoleo / Bivy / Motorola Defy** | Closed | Satellite | Email/SMS in and out | **C** via email or SMS to the device | S–M | Needs the device and subscription; niche. |
| 34 | **APRS / amateur packet radio** | Open protocols | VHF radio | Yes | Not possible for our users | — | Needs an amateur radio licence; encryption is not allowed on amateur bands. |
| 35 | **LoRaWAN / Helium** | Mixed | LoRa to gateways | Yes | Not useful (needs network gateways, not peer to peer) | — | — |
| 36 | **Wi-Fi Aware (NAN)** | Android API | Wi-Fi | Yes | A transport for *our* mesh, not another app | M | Candidate for 11.4+, supported on many recent phones. |

## 3. Total count

| Group | Count | Apps |
|---|---|---|
| Linkable now, shipped in 11.3.0 (share sheet, D) | 8 | WhatsApp, Signal, Telegram, SMS, email, AirDrop, Quick Share, OEM share apps (any app on the phone, really) |
| Linkable with a LoRa radio (B) | 3 | Meshtastic, MeshCore, Reticulum (RNode) |
| Linkable by direct BLE (A) | 1 realistic (+2 extreme) | BitChat (realistic); Briar and Berty only with very large effort |
| Linkable through our internet bridge (C) | 13 | Nostr (+BitChat online), Telegram, Matrix/Element, SMS/satellite SMS (SOS-only last resort, costs money), email/Delta Chat, Zello, Meshtastic MQTT, Briar (headless), Reticulum (TCP), Jami, Session, SSB/Manyverse, Garmin-type satellite messengers |
| Not possible / not worth it | 14 | Bridgefy app, FireChat, Serval, goTenna, Apple satellite, Apple Find My, Google Find My, other Nearby apps, OEM satellite, APRS, LoRaWAN/Helium, Signal automated (ToS), Cwtch (low value), Berty direct |

**Distinct apps/networks we could link to automatically (A + B + C, no double counting): 15** (Meshtastic, MeshCore, Reticulum, BitChat, Briar, Nostr, Telegram, Matrix, SMS, email, Zello, Jami, Session, SSB, satellite messengers), **plus every app on the phone through the share sheet.** Ranked by value for pilgrims vs effort:

Free routes first. SMS is deliberately last because it costs the user money.

1. **Our own mesh** (BLE / Nearby / LAN) – free, already shipped, carries everything.
2. **Our internet bridge** – free when any one member has data or Wi-Fi; already shipped (*Share my internet*).
3. **Meshtastic over BLE** (M) – km-range text for group leaders who carry a cheap radio, no running cost. Behind a feature flag (11.4).
4. **Telegram bot bridge** (S–M) – families at home follow the group; uses our existing Cloudflare bridge, free.
5. **Nostr bridge** (S–M) – open and free, also reaches BitChat users when online.
6. **BitChat public-channel BLE interop** (L) – the only realistic phone-to-phone link with another offline app.
7. **Matrix bridge** (M) – for agencies that self-host.
8. **MeshCore** (M) – second LoRa network if users ask.
9. **Email / Delta Chat** (S–M).
10. **Briar headless gateway** (M), **Reticulum** (L), **Zello** (M), **Meshtastic MQTT** (S), **Jami / Session / SSB / satellite messengers** (L, low demand).
11. **SMS – last resort, SOS only.** Stays exactly as today: the SOS screen can open the SMS composer with the alert text, the user confirms and taps Send. It is never sent automatically and is **not** extended to normal group messages, because SMS is expensive (especially when roaming).

## 4. Code share and joining without a cable – what is safe

| Idea | Verdict | Why |
|---|---|---|
| **Join by a short 6-digit code, fully offline** | **Deferred to 11.4 (design below)** | A 6-digit code has about 20 bits. If it carried the group key, anyone nearby could guess it in seconds. Today's 6-character codes are only a local lookup on the leader's phone and the app says so honestly. A safe version needs a public "join request" channel in the mesh: the joiner broadcasts the code + its X25519 public key, the leader's phone shows "Ahmed wants to join – Allow?", and only then sends the group key encrypted to the joiner's key. The code expires after 15 minutes and is single use. This is a protocol change on Android and iOS, so not a quick win. |
| **QR code with the key** | **Shipped (existing)** | The QR already carries the key; the camera is the secure channel. |
| **Invite link through the share sheet** | **Shipped (existing, wording updated)** | `umrahoffline://join?...` link. 11.3.0 removed "radar" wording and translated the alerts. Note: WhatsApp does not make custom-scheme links tappable. A small https page that forwards to the app would fix that, but it needs web hosting (Hostinger needs Mehboob's go-ahead). |
| **Share a message outside the app** | **Shipped in 11.3.0** | Long-press a group text → *Share outside the app*. The link is sealed with the group key and signed, expires after 7 days, and opens only on phones already in that group. Anyone else sees only the plain text the sender chose to include. |
| **Tap phones (NFC)** | Deferred | Android Beam is gone. Phone-to-phone NFC now needs host-card emulation plus a reader on the other phone – a native module. Medium effort, no big gain over QR. |
| **Tap/proximity join over Nearby** | Deferred to 11.4 | Same security problem as the short code: needs the join-request handshake above. |
| **Share this app offline** | **Recommended: point to Play Store's built-in sharing; quick win for 11.3.x (not in this build)** | Play Store → profile → *Manage apps & device* → *Share* sends the app over Bluetooth/Wi-Fi with Play verification, no internet needed. Sending our own APK file ourselves is a grey area under Play's *Device and Network Abuse* policy (apps must not install or update apps outside Play), so we only guide users to Play's feature. |

## 5. What shipped in 11.3.0 from this survey

- Share a message outside the app (sealed, signed, 7-day expiry, group members only) – `src/features/share/messageLink.ts`, tests in `__tests__/messageLink.test.ts`.
- Invite and deep-link alerts translated into all 26 languages; "radar" wording removed from the invite text.
- Everything else above is designed, not built, and stays behind future feature flags.
