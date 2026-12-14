# Open-source notices — Linked networks (feat/ble-interop)

No third-party source code is copied into the app for the interop feature. Implementations are clean-room from public
specifications; the items below are the specifications, test data and libraries used, with their licences.

| Item | Use | Licence |
|---|---|---|
| BitChat (permissionlesstech/bitchat @ 04995f68) — whitepaper, BinaryProtocol, courier-test-vectors.json | protocol facts, golden test vectors | Unlicense (public domain) |
| bitchat-android | behaviour reference only, no code | GPL-3.0 (not incorporated) |
| Meshtastic protobufs / client API docs | field numbers and UUIDs as facts; own codec | GPL-3.0 (not incorporated) |
| MeshCore companion_protocol.md (@ 75b04ef0) | frame layouts, examples used as tests | MIT — Copyright (c) MeshCore contributors |
| NIP-01, NIP-17, NIP-44, NIP-59, NIP-BE (nostr-protocol/nips) | specifications | public specs |
| NIP-44 test vectors (paulmillr/nip44 @ 671a1f04) | `__tests__/fixtures/nip44.vectors.json` | MIT / public domain (as published) |
| Samiz (KoalaSat/samiz @ 31c6d7a9) | NIP-BE wire behaviour reference | MIT — Copyright (c) 2024 KoalaSat |
| BIP-340 test vector 0 | test | BSD-2-Clause (bitcoin/bips) |
| Briar headless README | REST/WS API facts and one example event (test fixture) | Briar is GPL-3.0; used only over HTTP as a separate program |
| Telegram Bot API, Matrix C-S API, Delta Chat spec, RFC 1950/1951/5322/2047 | specifications | public docs |
| ble-reticulum spec (torlando-tech) | reference only (deferred) | MIT |
| OEPB drafts (draft-sharma-oepb-01) | reference only (deferred) | IETF Trust |
| @noble/curves, @noble/hashes, @noble/ciphers | crypto primitives (already app dependencies) | MIT — Copyright (c) Paul Miller |

Trademarks: BitChat, Meshtastic, MeshCore, Telegram, Nostr clients, Matrix/Element, Delta Chat and Briar are names of
their respective owners. They are used only to state compatibility; no affiliation or endorsement is implied.

## Amiri (Arabic display font)
- Files: `assets/fonts/Amiri-Regular.ttf`, `assets/fonts/Amiri-Bold.ttf`
- Upstream: https://github.com/aliftype/amiri (The Amiri Project Authors)
- Licence: SIL Open Font License, Version 1.1 — full text bundled at `assets/fonts/OFL.txt`.
- Use: Arabic display headings (`typography.arabicDisplay`), bundled natively via the `expo-font` config plugin (v11.4.1).
- No modifications were made to the font files.

## 11.7.0 Platinum UI additions (ported from RoamMesh 1.2.0)
- **Plus Jakarta Sans**, **IBM Plex Sans Arabic**, **JetBrains Mono** — SIL Open Font License 1.1, bundled offline in `assets/fonts/` (licence texts `OFL-*.txt` next to the fonts).
- **lucide-react-native** (Lucide icons) — ISC licence (portions MIT, Feather).

## SmartPath engine (experimental, off by default)
- `modules/smartpath-infoengine` packages the SmartPath Information Delivery Engine (`libinfoengine.so`, owner-proprietary, SmartPath Apps) only in QA builds made with `EXPO_PUBLIC_SMARTPATH_ENGINE=1`; release builds do not contain the library. Licence texts are in `modules/smartpath-infoengine/licenses/`. zlib is the Android system library. If the engine is ever enabled in a distributed build, these notices must also be shown in the app.
- **Zstandard 1.5.7** — engine codec (statically linked). BSD-3-Clause — Copyright (c) Meta Platforms, Inc. and affiliates.
- **Unishox2 6ec2ff0** — engine short-text codec (statically linked). Apache-2.0 — Copyright (C) 2020 Siara Logics (cc).

## Offline maps (§99 step 3, A29 / U011)
- **MapLibre Native** (Android `org.maplibre.gl:android-sdk` and its annotation, scale-bar and turf plugins, pulled in by
  the React Native binding) — BSD-2-Clause — Copyright (c) MapLibre contributors; portions Copyright (c) Mapbox. Map
  renderer for the offline Haram maps.
- **@maplibre/maplibre-react-native 11.5.1** — MIT — Copyright (c) 2022 MapLibre contributors; Copyright (c) 2015-2020
  Mapbox. React Native binding for MapLibre Native.
- **Protomaps basemap tiles / PMTiles format** (protomaps/basemaps, protomaps/PMTiles) — the bundled files
  `assets/maps/makkah_haram_z15.pmtiles` and `assets/maps/madinah_nabawi_z15.pmtiles` were cut from a Protomaps
  basemap build with `scripts/extract-haram-pmtiles.sh` (build-time only; the app never downloads tiles). Protomaps
  tooling and schema: BSD-3-Clause — Copyright (c) Protomaps LLC.
- **OpenStreetMap data** — © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0
  (https://www.openstreetmap.org/copyright). The two map files are a Produced Work from OSM data; the map shows the
  "© OpenStreetMap contributors" attribution on screen (`src/engines/OfflineMapBootstrap.ts`, MapLibre attribution on
  in `src/components/HaramVectorMap.tsx`). Low-zoom layers of the basemap may include Natural Earth data (public domain).
