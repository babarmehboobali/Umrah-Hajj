# Hajj & Umrah Offline Chat

A free Android app that keeps pilgrim groups in touch in Makkah and Madinah when mobile data is jammed or unavailable. Phones talk to each other directly over Bluetooth and local Wi-Fi, with no internet and no SIM data needed.

Get it on Google Play: https://play.google.com/store/apps/details?id=com.smartpathapps.umrahoffline

Built by SmartPath Apps. Licensed under the MIT License (see LICENSE).

## What it does

- Offline group chat and push-to-talk voice between nearby phones (Bluetooth LE and local Wi-Fi)
- Find your group: radar with distance and direction to each member
- Offline maps of Masjid al-Haram and Masjid an-Nabawi, with saved pins for your hotel, gate or meeting point
- Guided Umrah steps and a 5-day Hajj walkthrough
- 18 languages, including full right-to-left support for Arabic, Urdu, Persian, Pashto and Sindhi

## Tech stack

Expo and React Native (TypeScript, strict mode), native Opus voice codec in C++, MapLibre offline tiles, SQLite, Jest tests.

## Build and test

```bash
npm install
npm test
npm run typecheck
npx expo prebuild --clean
```

The recitation files in `assets/audio/` are silent placeholders; see `assets/audio/README.md`.

Release builds are signed with keys that are not in this repository. See `docs/` and `release-verifier/README.md` for the release process and content checks.

## Release content gate

Religious text that has not been approved and the excluded Husary recordings must not reach any distributable build.
The gate is the independent release verifier in `release-verifier/`, run only through `release-verifier/rv` from a
trusted checkout (never through npm or EAS hooks): it builds the release input from an exact commit with the excluded
files removed, pins every build-influencing configuration file, checks every file of the final APK / AAB / IPA / .app /
OTA export, and writes a verification record tied to the artifact SHA-256; `rv eligible` is the distribution decision.
The pre-bundle check, the static scan, the Metro stub, `scripts/postBundleContentGate.js` and the EAS hooks are early
warnings only. Out of scope: a compromised build machine or release checker, or a party holding full release
credentials; arbitrarily encoded content is not detected (it is prevented by provenance, the lock and pinned
dependencies). A real EAS worker build, real store signing and a real iOS artifact are not verified yet. Details:
`docs/RELEASE_CONTENT_GATE_IMPACT.md`.

## Contributing

Issues and pull requests are welcome. Please report security problems as described in SECURITY.md rather than in a public issue.

## Contact

admin@smartpathapps.com
