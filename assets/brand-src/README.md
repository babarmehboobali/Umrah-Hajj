# Brand sources — Hajj & Umrah Offline Chat (v11.2.0)

Everything is generated from code by `brand.py` (SVG → PNG with resvg, text with Pillow).

```
cd /tmp/x && npm i @resvg/resvg-js@2          # once
RESVG_DIR=/tmp/x python3 assets/brand-src/brand.py
```

| Output | Use |
|---|---|
| `assets/icon.png` (1024, opaque) | iOS icon + legacy launcher |
| `assets/adaptive-icon.png` / `-background.png` / `-monochrome.png` | Android adaptive icon (fg, bg, Android 13 themed) |
| `assets/splash-icon.png` (green mark) / `splash-icon-dark.png` (sand mark) | expo-splash-screen light / dark |
| `assets/brand/smartpath-mark-*.png` | SmartPath Apps mark in the splash hand-off screen |
| `store/graphics/play-icon-512.png` | Play hi-res icon — downscaled from the SAME `icon.png` (no "icon mismatch") |
| `store/graphics/feature-graphic-1024x500.png` | Play feature graphic |

Design: deep green `#1D4A3A` field, a single faint 8-point star (Rub el Hizb outline) as the only motif, and a sand `#E8D6B0` chat bubble.
The bubble holds a small 8-point star inside radar rings, meaning offline chat plus find your group.
There is no text in the icon and no glow, and it was checked at 32/48 px (`proof-small-sizes.png`).
The SmartPath mark is the company "SP" path, flattened to one colour.
