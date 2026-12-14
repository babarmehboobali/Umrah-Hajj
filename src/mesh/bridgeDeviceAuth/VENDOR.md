# Vendored: SmartPath bridge device authentication `dk1`

Source: `SmartPath-Unified-Communication-SDK` at commit `69e2b53`. Spec: `relay/BRIDGE_DEVICE_AUTH.md` there.
Do not edit the vendored files here; change the SDK, copy them again byte for byte, and update this table and the
hashes pinned in `__tests__/bridgeDeviceAuthVendor.test.ts`.

| SDK file | Copy in this repo | SHA-256 |
|---|---|---|
| `relay/client/deviceAuth.ts` | `src/mesh/bridgeDeviceAuth/deviceAuth.ts` | `429b9570f13b86e3b8b2d0c212c0ebde7c7bae45902d4829d10542e479bfd8dc` |
| `relay/worker/deviceauth.js` | `cloudflare/umrah-mesh-bridge/src/deviceauth.js` | `478f3181b161512a3c668ff3423edfe21974509bbf16d49489fbf4969bd6f0a1` |

App glue (not vendored): `signer.ts` (crypto from `@noble/curves/ed25519` and `@noble/hashes/sha256`, request host),
`deviceKey.ts` (32-byte seed from `expo-crypto`, kept in SecureStore under `smartpath-bridge-device-v1`).
Used only when the build is a `device-qa` bridge build (`src/config/bridge.ts`); release builds keep the bridge held.
