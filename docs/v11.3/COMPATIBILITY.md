# Cross-device compatibility — Hajj & Umrah Offline Chat 11.3.1-interop

Scope: the **BitChat-protocol BLE link** (our second GATT profile, `ForeignBleLink.kt`) and how it interoperates
across Android OEMs, Android 8–17, and iOS (via the BitChat iOS app). Our **own mesh** (service
`7A4F0001-…`) is unchanged and already ships on 11.2/11.3; this doc only covers what the interop work adds.

Legend: **Verified** = run on a real device/emulator in this project · **By spec** = follows the published
BitChat/Android/iOS contracts but not yet device-tested here · **Untested** = no evidence yet, test before promoting.

## 1. BitChat iOS interop — protocol parity

| Item | Our value | BitChat iOS value (permissionlesstech/bitchat @ 04995f68) | State |
|---|---|---|---|
| Service UUID (mainnet) | `F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C` | same (`BLEService.swift`) | By spec (UUID match verified in source) |
| Characteristic UUID | `A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D` | same | By spec |
| Characteristic properties | read / write / write-no-response / notify, one value = one packet | same | By spec |
| GATT role | symmetric: we run BOTH a server and a client, like BitChat | both peripheral + central | By spec |
| MTU | request 517, cap payload at MTU−3 | iOS negotiates ≤512 | By spec |
| Fragment size | 469 B (`bleDefaultFragmentSize`), TS-side fragmentation (type 0x20) | 469 B | By spec; unit-tested against iOS vectors |
| Packet codec / signatures / padding | clean-room from the Unlicense iOS repo + `courier-test-vectors.json` | — | Verified (521 Jest tests incl. iOS golden vectors) |
| Advertising | **legacy** `AdvertiseSettings` (ADVERTISE_MODE_BALANCED), service UUID in the main AD | iOS advertises the service UUID | By spec |
| Extended advertising (BLE 5) | **NOT used** — stays discoverable by iOS and by Android 8 | n/a | By spec |

**Known iOS-background limitation (documented, not a bug):** when the BitChat iOS app is *backgrounded*, iOS moves the
service UUID into the BLE "overflow" area, which Android's `ScanFilter`-by-UUID does **not** surface. So Android→iOS
discovery is reliable when BitChat is in the **foreground** on the iPhone. This is a platform limitation shared by
BitChat itself; the two-phone checklist therefore keeps BitChat on screen on the iPhone. (Backgrounded iOS peers are
still reached indirectly once any foreground Android/iOS BitChat node relays the packet.)

## 2. Android OEM matrix

| Brand / skin | Second advertiser (peripheral) | Scanner + GATT client (central) | Notes | State |
|---|---|---|---|---|
| Pixel / AOSP | needs `isMultipleAdvertisementSupported` | yes | reference behaviour | By spec |
| Samsung (One UI) | usually supports multi-advertisement | yes | good BLE peripheral support | By spec |
| Xiaomi / HyperOS / MIUI | varies by chipset | yes | aggressive battery killer — see §4 | By spec |
| Oppo / OnePlus / Realme (ColorOS) | varies | yes | **user's OnePlus is the primary device test** | Untested (awaiting device) |
| Vivo / iQOO (Funtouch/OriginOS) | varies | yes | battery killer — see §4 | By spec |
| Huawei / Honor (no-GMS, HMS) | varies | yes | **no Google Play Services** — see §3 | By spec |

**If the phone cannot run a second advertiser** (`isMultipleAdvertisementSupported == false`, common on older/low-end
chips), the foreign link automatically falls back to **client-only**: it still scans and connects to nearby BitChat
peers and relays their traffic; it just will not advertise itself as a BitChat peripheral. The UI status shows
`advertising: false` in that case. Our own mesh is unaffected.

## 3. Google Play Services / Nearby fallback

- The BitChat link uses **only raw Android Bluetooth LE APIs** (`BluetoothLeAdvertiser`, `BluetoothLeScanner`,
  `BluetoothGattServer`, `connectGatt`). It has **no dependency on Google Play Services or the Nearby Connections API**,
  so it works on Huawei/Honor and other no-GMS devices. — By spec.
- Our *own* mesh's optional Nearby transport already degrades gracefully when GMS is absent (BLE + LAN still run); the
  interop profile adds nothing that needs GMS.

## 4. Android version / permission matrix

| Android | API | BLE permissions the link needs | Handling | State |
|---|---|---|---|---|
| 8.0–11 | 26–30 | legacy `BLUETOOTH` + `BLUETOOTH_ADMIN` (install-time) **and runtime `ACCESS_FINE_LOCATION`** for scanning | app requests FINE_LOCATION for the mesh already; `canBleScan()` returns true pre-31 but a scan yields nothing until location is granted | By spec |
| 12–13 | 31–33 | runtime `BLUETOOTH_SCAN`, `BLUETOOTH_ADVERTISE`, `BLUETOOTH_CONNECT` | `canBleScan/Advertise/Connect()` gate every call; a missing grant raises `onForeignError`, never a crash | By spec |
| 13+ | 33+ | `POST_NOTIFICATIONS` for the foreground service | already requested | By spec |
| 14–15 | 34–35 | foreground-service type `connectedDevice`; 16 KB page sizes | FGS type declared; 16 KB alignment checked in CI | By spec (16 KB check Verified) |
| 16–17 | 36–37 | same as 14–15; stricter background limits | link only runs while the app/FGS is active | By spec |

`BLUETOOTH_SCAN` is declared **without** `neverForLocation` (plugins/withStoreReviewHardening.js) because the link may
derive location-adjacent data from nearby devices; this keeps pre-12 scanning working too.

## 5. OEM battery-killer guidance (shown to the user, not auto-changed)

Xiaomi/HyperOS, Oppo/OnePlus/Realme ColorOS, Vivo and Huawei aggressively kill background BLE. For a reliable relay
the user should, on those phones: lock the app in recents, set battery to **No restrictions / Allow background**,
disable "MIUI/ColorOS battery optimisation" for the app, and keep the ongoing mesh notification enabled. The app keeps
a foreground service while the mesh is armed; the link stops cleanly when the switch is turned off. (We never change OS
battery settings programmatically — that needs the user.)

## 6. What is NOT claimed

- No iOS build of *our* app yet; "iOS interop" means an iPhone running **BitChat** exchanging public packets with our
  Android app, not our app on iOS.
- Everything marked **By spec / Untested** must pass the two-phone (and one-iPhone) checklist before any of it is named
  on the Play listing. Per the user: only networks that actually pass the test get named.
