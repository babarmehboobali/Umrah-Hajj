I found about 30 projects that aren’t on your list. About eight of them publish a protocol or SDK you could legally build against. Most of the rest are dead, iPhone-only, or closed with no spec. I’ve marked anything I couldn’t confirm as unsure, and “(memory)” means a fact I didn’t re-check this session. User counts are almost never published, so I’ve used GitHub stars or store ratings where I could find them. None of this is legal advice.

1–2. Projects not on your list, with how to link to each

A. Phone-to-phone mesh apps you could relay with directly

Knit — GPL-3.0-or-later. Uses Wi-Fi Aware and Bluetooth LE together, relays hop by hop, and can use a Meshtastic LoRa board if one is paired. Messages are signed CBOR frames with end-to-end encryption. Package app.getknit.knit, on Google Play and F-Droid. Needs Android 10+, and the iOS version isn’t released yet. Users: unsure.
How to link: The relay spec is in docs/SPOOL_PROTOCOL.md; where the BLE frame spec lives is unsure, so you may have to read their source. The easier route: Knit’s LoRa traffic goes through Meshtastic, so Meshtastic support reaches it indirectly.
Legal: Write your own implementation from their docs. Copying their code makes your app GPL.
qaul.net — AGPL-3.0. Builds a mesh over BLE, local Wi-Fi networks and internet links. Latest release is v2.0.0-beta.18, and beta.17 shipped an Android APK. About 703 GitHub stars. Play Store package: unsure.
How to link: It’s built on a fork of the Rust libp2p networking library. The BLE layer is qaul’s own, and its format is in their source code (no separate spec doc found).
Legal: If you embed libqaul, your whole app must be released under AGPL.
Zemzeme (whisperbit-labs/zemzeme-android) — a fork of BitChat 1.7.0 for Android that adds an internet transport. Licence presumably public domain like BitChat (unsure). No Play listing found.
How to link: If you speak BitChat’s Bluetooth protocol, you probably reach these users too (unsure).
Reticulum (LXMF message format) apps beyond Sideband:
Columba — MIT licence, native Android (Kotlin). Works over BLE, TCP, or a LoRa radio. Installed from GitHub releases or Obtainium, not Play. About 686 stars.
Ratspeak — AGPL-3.0, written in Rust. Works over Wi-Fi, BLE and LoRa, on Android and Linux. Its v1.1.0 works with Reticulum 1.6.0 and LXMF 1.3.0.
Reticulum Mobile App — AGPL-3.0, Android and iOS. Runs over LoRa or the internet; no phone-to-phone BLE mentioned.
Reticulum MeshChat — MIT, desktop.
How to link: Implement Reticulum and LXMF once and you can talk to all of these. Whether Columba’s and Ratspeak’s Bluetooth links can talk to each other is unsure; test both.
Legal: Reticulum itself may have moved to its own “Reticulum License” with extra use restrictions (memory, unsure). Read the current licence text before you ship.
Samiz, and the Nostr Bluetooth spec (NIP-BE) — NIP-BE is a draft spec for Nostr apps to sync over BLE. It compresses messages and splits them into chunks to fit Bluetooth’s small packet sizes.
Spec details: It advertises service 0000180f-0000-1000-8000-00805f9b34fb, with write characteristic 87654321-… and read/notify characteristic 12345678-…. Note that 0x180F is the Bluetooth SIG’s Battery Service UUID, so it can collide with other devices.
Maturity: The spec page itself warns it has only been implemented once and needs review.
Samiz (MIT, 78 stars, no store package) uses the same design. It’s probably that one implementation (unsure).
How to link: Wrap your messages as signed Nostr events and implement the BLE layer from the spec. Any phone that later gets internet can push them to Nostr relays.
Legal: Low risk. One catch: BitChat’s Nostr private messages use its own format and won’t work with other Nostr clients.
Fernweh / Offline Protocol — Fernweh is on iOS and Android and uses Wi-Fi Direct and Bluetooth. The company publishes an Android SDK (com.offlineprotocol:offline-protocol-sdk) that does BLE mesh plus internet relay, with MLS end-to-end encryption. The SDK is AGPL-3.0-only.
How to link: Embed the SDK. Whether Fernweh itself speaks exactly what the SDK does is unsure.
Legal: AGPL applies to your whole app. Also note it runs a points system, so it has crypto ties, which may not sit well with a Hajj audience.
Berkanan SDK / Berkanan Messenger — iOS, watchOS, tvOS and macOS only. Floods messages with a hop limit (TTL), range about 70 m. Its GitHub page calls it open source but shows no licence file. The App Store listing has 264 ratings, and the Lite app hasn’t been updated in about 2 years.
How to link: You’d have to port the protocol to Android from its Swift and protobuf source. Without a licence file, ask the author before copying anything.

B. Wi-Fi / hotspot only (no Bluetooth relaying)

Meshenger — GPL-3.0, voice and video calls over a local network. F-Droid d.d.meshenger, version 4.4.8 (August 2025). It’s direct calling between devices; it doesn’t relay messages.
Jami — GPL (memory), package cx.ring (memory). Works on a LAN with “Local Peer Discovery” turned on, which uses multicast. On Android it can also run as a local DHT node.
Tox (e.g. the aTox app, package ltd.evilcorp.atox, memory) — LAN discovery broadcasts a small UDP packet on port 33445.
How to link any of these: Embed their library on a shared phone hotspot. This is heavy for a small win; none of them relay over Bluetooth.

C. Dead or paused (no point linking)

Murmur (formerly Rangzen) — Android, delay-tolerant (store-and-forward) over Bluetooth and Wi-Fi Direct, security-audited by iSEC.
Rumble — GPL-3.0, org.disrupted.rumble. Last release 1.0.2 in 2016, last code push 2017.
Manyverse (Secure Scuttlebutt) — discontinued and moved to F-Droid’s archive.
P2P Matrix / Pinecone — Apache-2.0, on hiatus until it gets funding.
Underdark — library under a modified Apache licence that requires a credit line in your store listing.
Ayanda (Wi-Fi Direct and Bluetooth library) — status unsure, probably dormant.
Peers (x0net) — Android, over MeshCore and Bluetooth. Has 0 stars.

D. Closed or unclear, with no published spec (avoid)

OSHI MESH (proprietary), VeilMesh, Mesh Bleps, RelayBLE (all iOS), NOLOSS and Zerion (unsure).

E. Specs and building blocks, not apps

OEPB — an individual IETF draft from June 2026 for emergency broadcast over BLE. Service 4F455042-0001-4F45-5042-4D4553480000, with advertising format and fragmentation defined. It’s experimental, has no official IETF standing, and lists no implementations. Worth borrowing its design for resisting broadcast-flooding attacks.
Bluetooth SIG Mesh — designed for lighting and IoT. Phones don’t support it natively. There is a BSD-licensed Android library (Nordic’s nRF Mesh), but no chat app uses it.
Google Nearby Connections — works offline, but it’s proprietary and only connects apps that share a service ID, so it’s not useful for talking to other apps.

F. Bridges that already exist (proof that relaying works)

BitChat–MeshCore bridge firmware: a MeshCore radio shows up as a BitChat peer and relays messages in both directions.
Meshtastic BitChat plugin: a fork of the Meshtastic firmware that carries BitChat messages over LoRa.

Interop hooks for the apps you already know

BitChat: public domain. Service UUID F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C, characteristic A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D. Whitepaper v2.0 is dated July 6, 2026.
Meshtastic: BLE service 6ba1b218-15a8-461f-9fa8-5dcae273eafd. You send ToRadio messages, read FromRadio, and FromNum notifies you when new data is waiting (protobufs, MTU 512).
MeshCore: uses the standard Nordic UART service (6E400001/2/3-…) with frames of up to 172 bytes. The firmware is MIT, but the official apps are closed. The protocol docs say they’re still being written.
Briar: the Bramble protocol specs are published. But adding a contact means scanning QR codes in person, so you can only reach Briar users who are already contacts; you can’t relay for strangers.
Berty: the Android app is currently unavailable while they ship a security update.

Legal risks that apply across the board

Licences: Write your own implementation from the published spec rather than copying code. GPL code (Meshtastic, Briar) or AGPL code (qaul, Ratspeak, the Offline Protocol SDK) inside your app changes your own licence.
Trademarks: Meshtastic lets you use its “M-Powered” logo to show compatibility without asking. MeshCore is in a trademark dispute.
Google Play: Play rejected a Manyverse update for lacking terms of service, which led to a required EULA. Expect to need user-generated-content rules (a EULA, report and block).
Saudi Arabia: Phone Bluetooth and Wi-Fi are fine. Carrying or using LoRa radios is less clear: the Saudi regulator’s (CST) rules for general short-range devices exclude network-based ones such as LoRa networks. Check with CST before telling pilgrims to bring radios. Saudi data-protection law (PDPL) likely applies too (memory).
Takedowns: India’s cybercrime agency reportedly had GitHub disable three BitChat repositories in July 2026. Keep your own mirror of any code you depend on.

One engineering note: To be discoverable by several of these apps at once, use Android’s multiple advertising sets (API 26+) and rotate between them. Several 128-bit UUIDs won’t fit in one legacy advertisement.

3. Top 5 to add first
BitChat (BLE): the biggest phone-only user base on Android and iOS, public domain, a documented whitepaper, and bridges already exist. The risk is that its protocol changes quickly, so pin versions.
Meshtastic (your app connects to a user’s radio over BLE): the largest LoRa community and a stable, documented client API. It’s GPL, and the Saudi radio question is open.
MeshCore companion protocol: MIT licence, and you can reuse the BitChat bridge firmware. Its docs are less mature, and the trademark dispute matters if you use the name.
Reticulum / LXMF: implementing one protocol reaches Sideband, Columba, Ratspeak, NomadNet and MeshChat. Confirm the licence and whether their Bluetooth links are compatible first.
Nostr Bluetooth spec (NIP-BE): few users today, but it’s an open, simple standard. Signed Nostr events also give you an easy way to push messages to the internet when any phone gets a connection.

Ones to watch rather than build now: Knit (new, active, GPL), qaul (still beta, AGPL), the OEPB draft, and a Berkanan port if the author confirms a licence.

Want me to turn this into a doc you can keep updating?
