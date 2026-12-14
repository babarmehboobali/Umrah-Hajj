# 11.4.1 — default-ON mesh range, battery-heavy opt-in, and the new icon

## Range-extending features — ON at first start (user t258u + t261u)
Applied to new installs and migrated once for existing installs (see `useInteropStore` merge + `allNetworksOn`).

| Feature | Default | Where | Notes |
|---|---|---|---|
| Community relay / forwarding (carry other phones' encrypted messages) | **ON** | `useAppStore.communityRelayEnabled = true` | existing default, kept |
| Internet bridge (global relay) | **ON** | `useAppStore.internetBridgeEnabled = true` | inert until bridge accounts exist; free tier only |
| All linked networks (telegram, bitchat, briar, matrix, deltachat, meshtastic, nostr, meshcore, nipbe) | **ON** | `flags.DEFAULT_INTEROP_FLAGS` (v11.4.1) | one-time migration flips existing installs ON; user opt-out preserved |
| BitChat 2nd BLE profile + NIP-BE | **ON** | starts via interop gateway when flags ON | own advertiser/scanner isolated from own mesh |
| Store-and-forward | **ON** | mesh engine (always on) | queues for offline peers |
| LAN / Wi-Fi transport | **ON** | mesh transports | used when available |
| Nearby (where available) | **ON** | mesh transports | device/permission dependent |
| Background relay (balanced) | **ON** | foreground service | balanced duty, not max power |

## Battery-heavy modes — OFF at first start, user-enabled with a battery warning (t261u)
| Mode | Default | Warning shown |
|---|---|---|
| **Maximum range** (continuous all-the-time scanning, full-power advertising, long-range Coded-PHY BLE + Wi-Fi Aware) | **OFF** | `rangeMaxDesc`: "Scans all the time, sends at full power … Uses about 15–25% battery an hour and can warm the phone. Turns itself down below 15% battery unless an SOS is active." |

Maximum range auto-steps-down below 15% battery unless an SOS is active. SOS is never throttled.

## New app icon (user t260u — "logo still not Islamic and highly colourful")
- Original, calm, **two-colour** (deep emerald `#0F2E22` + gold `#D9B673`) mark: a minimal gold Kaaba cube under an
  8-point star (rub el hizb) with three faint signal/mesh arcs (the "offline mesh" idea). No copyrighted art.
- Rendered from ONE SVG source (`assets/icon-src/*.svg`, `tools/icon/make_icon.py`) so the **Play 512×512 hi-res icon
  is the exact same artwork as the launcher** — this is what the Tamweel rejection was about (icon mismatch).
- Outputs: `assets/icon.png` (1024), adaptive `assets/adaptive-icon.png` (foreground 432), `-background.png`,
  `-monochrome.png` (themed icon), plus previews in `assets/icon-src/preview/` (play-hi-res-512, launcher-192,
  adaptive-foreground-432, monochrome-432).
- **Needs user approval before the Play Store listing icon is changed.** Previews are for that approval.
