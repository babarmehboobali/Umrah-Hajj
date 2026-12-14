# SmartPath engine — experimental, off by default (Hajj & Umrah Offline Chat 11.9.1 / 29)

`modules/smartpath-infoengine` is a local Expo module vendored from SmartPath-Unified-Communication-SDK
(`tools/vendor-expo-module.sh`; source commit and file hashes in its `VENDOR.txt`, including the rm-ie-v1 group kit
in `src/group/`; SDK commit 1675c5f, with the P8 whole-engine memory accounting). The group kit files are
byte-identical to the RoamMesh copy (17034a5), so both apps run the same kit; the wrapper, its contract, the bridge and
the libraries are newer (optional memory diagnostics only; pinned in `__tests__/ieGroupKit.test.ts`). It is
EXPERIMENTAL. With the flag off nothing loads it. With the flag on, Hajj is at rm-ie-v1 stage **H1, receive-only**
(SDK `documentation/SECURE_TRANSPORT_ADAPTER.md`, section 12): it opens the group text sidecar `_ie` and advertises
`ief`, and it never attaches `_ie`. See "Group sidecar" below.

| Build | `EXPO_PUBLIC_SMARTPATH_ENGINE` | Engine library | Self-test reachable |
| --- | --- | --- | --- |
| Release (`scripts/build-release.sh production`) | must be unset; the script refuses otherwise | not packaged | no (route redirects home) |
| Normal QA (`scripts/build-release.sh qa`, Google test ads) | must be unset; the script refuses otherwise | not packaged | no |
| SmartPath QA (`scripts/build-smartpath-qa.sh`) | `1` | arm64-v8a | Settings > About > "SmartPath engine self-test (QA)", or `umrahoffline://smartpath-selftest` |

There is no send build: `EXPO_PUBLIC_SMARTPATH_ENGINE_SEND` is refused by every script, and
`SMARTPATH_ENGINE_SEND_MODE` (`src/config/featureFlags.ts`) is the constant `'off'` in Hajj whatever the environment
says. The variable still shows up in the bundle's send mark if it leaks in, so the checks below catch it.

The flag is read at build time by Metro (JS, including Expo `.env` files) and by the module's Gradle file
(library packaging, shell environment only). Gradle does not track it for the JS bundle, so both
`build-smartpath-qa.sh` and `build-release.sh` delete the generated bundle before building.
`scripts/check-smartpath-off.sh` runs after `build-release.sh` (both modes): it fails unless each APK/AAB has no
`libinfoengine.so` and the bundle carries only the `smartpath-engine-build:off` and `smartpath-engine-send:off` marks,
whatever route the flags took. `build-smartpath-qa.sh` checks the reverse (`:on`, library present, debug signature)
and still requires `smartpath-engine-send:off`.

The engine library ships for arm64-v8a and x86_64 only, and the module is Android-only. Hajj iOS builds and
armeabi-v7a phones get no runtime: they never advertise `ief` and keep showing `smazB64` as before.

The self-test runs two in-memory engine sessions over a test-only ChaCha20-Poly1305 transport with fixed keys:
capability exchange, an exact multilingual message, a tampered packet refused, a replayed sequence number refused
by the test transport, and an exact SR1 location record. Results carry the literal `PASS`, `FAIL` or `UNAVAILABLE`
(testIDs `smartpath-selftest-run`, `-result`, `-detail`). The "Engine memory" line reads the engine's own accounting
(`engineMemory()`): the total before the first session, the peak during the test, and the total once every self-test
session and group runtime is closed. The self-test FAILS if that total is above the starting one; a library or bridge
without the accounting reports "memory accounting unavailable" and does not fail. The Network screen's engine card
(QA builds only, testID `engine-memory-status`) shows the total held now and the peak, read-only.

## Group sidecar (rm-ie-v1, stage H1)

| Build | Send mode | Advertises `ief` | Opens `_ie` | Sends `_ie` |
| --- | --- | --- | --- | --- |
| Release (flag off) | `off` (mark `smartpath-engine-send:off`, required by `check-smartpath-off.sh`) | no | no (key ignored as in 11.9.1) | no |
| SmartPath QA | `off` (fixed) | yes, on Android arm64/x86_64 when every check passes | yes | no (no send path) |
| Receive-only release (H1, product decision, not enabled) | `off` (`scripts/check-smartpath-receive-only.sh`) | yes | yes | no |

`smazB64` is always kept and always wins: when it decodes, it is shown at once and the engine copy is only verified
afterwards (counters). The engine text is used only for a body without `smazB64`, which no build sends. The relay-only
radio (`relay_` group, no group joined) gets no runtime. A radio-only restart (peer-name rotation) keeps the runtime,
its replay window and its learned adverts. The replay window is persisted in one new secureKv key,
`smartpath-ie-replay-v1`. The self-test's "Group sidecar" PASS lines cover native/TS associated data, the known-answer
vector, an in-process seal → `_ie` → open with a throwaway key (local only; nothing is transmitted), refusals of
tampered/misdirected/replayed fields and an untouched body without `_ie`; the screen also shows the live runtime's
send mode, advert mask and counters.

Next steps (not done): an Android build and device or emulator runs of this Hajj variant (no Gradle build was made
for this change), a mixed RoamMesh/Hajj group field test, release artefact checks, and stage H2 (send) together with
RoamMesh's `gated` stage.
