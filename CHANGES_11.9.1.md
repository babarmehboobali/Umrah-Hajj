# Hajj & Umrah Offline Chat 11.9.1 (versionCode 29)

## Fix (t626u / t627u)
The t615u redesign pointed the Guides tab at the toolkit list (`vault`) and hid the
Umrah ritual hub (`tawaf`). Du'as, the Tawaf/Sa'i round counter, Ihram step guide,
maps, timings and other pilgrim tools looked broken or missing.

- Guides tab is again the ritual hub: 7 Umrah steps, Tawaf & Sa'i counters (persisted),
  Umrah timer, round-by-round du'as, common mistakes, 5-day Hajj shortcut.
- A tool strip on that tab opens Du'as, Places, Hajj guides, timings, Fiqh / Qibla &
  prayer times, the 5-day companion, and the full Toolkit.
- Hidden-tab routes (`/(tabs)/ziyarah`, `/(tabs)/guide`, `/(tabs)/wayfinder`) are
  replaced by working modals (`/(modals)/wayfinder`, `/(modals)/fiqh-guide`,
  `/(modals)/toolkit`).

## Fix (t630u / t623u)
- My QR and group-invite QR codes are drawn on screen (not share-only, never a blank box).
- Light, dark and system themes save and reload immediately so the new look applies now.
- SOS, first aid and lost-and-found use country emergency numbers (SIM then locale).
  Unknown country defaults to Saudi Arabia 911 / 997 / 998. Change the country in
  Settings > Help, or from the SOS screen.
