# Hajj & Umrah Offline Chat — 11.4.1 (versionCode 18)

## What's new
- **New app icon** — a gold-rimmed crescent-and-Kaaba chat bubble with an offline badge; the Play
  512 icon is rendered from the exact same source as the launcher icon (pixel-identical).
- **Linked networks arrive as contact requests** — messages relayed from other open Bluetooth mesh
  apps (e.g. BitChat) now come in as a professional contact request with Accept / Decline / Block.
  Only after you Accept does a 1:1 chat thread appear. Public broadcasts stay in the Linked networks
  panel and never flood your chats. Background relay keeps working regardless, invisibly.
- **Range features on by default** — every feature that helps extend the mesh is ON for a bigger
  chain out of the box; you can turn any of them off. Battery-heavy "Maximum range" stays opt-in.
- **More Islamic look** — refined emerald + gold palette, six new Islamic themes, a bundled Arabic
  display face (Amiri, SIL OFL), an Islamic splash, and a subtle girih texture on headers and empty
  states (kept at low opacity so text contrast still passes WCAG AA).
- **Easier to find** — direct "Linked networks" entries on the More tab and in Settings; a
  "Requests from linked networks" row on Chats.
- Privacy, Terms, Data-deletion and Support links now point to the official pages on smartpathapps.com.

## Ads
- Google AdMob (banner, app-open, interstitial, rewarded "+6h"). Never shown on SOS or prayer/ritual
  screens. Rewarded unlock grants 6 ad-free hours, stacking to a 24-hour cap (enforced in-app).

## Technical
- Expo SDK 58 / RN 0.88 / Hermes. R8 minify + resource shrink; mapping.txt retained. 16 KB aligned.
- ABIs: armeabi-v7a, arm64-v8a, x86_64 (AAB). 556 unit tests pass; TypeScript strict clean.
