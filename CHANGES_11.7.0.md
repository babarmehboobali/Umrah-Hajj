# Hajj & Umrah Offline Chat 11.7.0 (versionCode 25)

Ported from RoamMesh 1.2.0 (feat/platinum-ui d0f4a97) onto Hajj 11.6.0 vc24 (4f863c5). Local commit only, not pushed, not published.

## Platinum design (Gemini design, adapted)
- New default theme **Platinum**: graphite Platinum surfaces with the Hajj sand-gold accent (#D9C3A0). A saved theme choice (Madinah, Kaaba, …) is kept.
- **Daylight** now uses the Platinum Daylight surfaces with the Hajj teal accent (#0D6B63).
- Bundled fonts: Plus Jakarta Sans (Latin), IBM Plex Sans Arabic (Arabic / Urdu / Persian / Pashto / Sindhi, RTL, no letter-spacing), JetBrains Mono. Amiri stays for Arabic headings / duas.
- Lucide icon layer (per-icon imports, Ionicons fallback) on every screen, including the Hajj-only screens.
- Floating Platinum tab bar; Hajj rule kept: 12 sp labels may wrap to two lines ("Hajj & Umrah"), bar grows with font scale.
- Platinum cards, buttons, badges, presence avatars, list rows, empty states (Girih texture kept), radar instrument face, chat bubbles, QR brightness boost, haptics, 48 dp targets.
- People nearby restyled (presence avatar, app + signal badges, 48 dp Add).
- SOS button text/icon are white on red in every theme (was dark-on-red in light mode).

## WhatsApp-level offline chat (RoamMesh 1.1.3 chat work)
Polls, stickers + emoji panel, view-once photos, live location, documents and short videos over fast links (Wi-Fi/Nearby), pin / archive / mark unread with swipe, global chat search + media/links/docs, reply privately from a group, chat wallpapers, chat export, block / report, drafts, 24 h text status. New message kinds are versioned: older app versions show an "update to open" hint instead of breaking.
Not possible offline: GIF search, video / group calls, multi-device.

## Unchanged Hajj rules
- Package, app name, Hajj content (Tawaf, duas, guides, sacred screens), AdMob IDs, groups, bridge config: unchanged.
- SOS is one tap. No ads on sacred or SOS screens; interstitials additionally wait 5 min after any SOS / sacred screen.
- Remove ads +6h per finished rewarded video, stacks to 24 h (4-block meter), greyed "No ad available, try later" when none is loaded. All features free.
- Hajj has no Kid mode, so the RoamMesh kid-mode limits are not active here.
- Cross-app presence (People nearby, friend requests) unchanged from 11.6.0, compatible with RoamMesh 1.1.2 / 1.2.0.

## Checks
- tsc clean; jest 948 passed / 3 skipped (95 suites).
- Chat strings: 26 languages (machine-translated in RoamMesh; app name replaced with "Hajj & Umrah Offline Chat").

## Not yet done / device risks
- Not opened on a real phone yet. Test: fonts in Urdu/Arabic, tab bar at large font scale, Daylight, SOS screen, chat attachments (video/docs need Wi-Fi/Nearby link), rewarded ad card.
- Hajj-only screens (Tawaf, duas, guides, vault, ziyarah) get the Platinum colours, fonts and icons but were not individually re-laid-out.
