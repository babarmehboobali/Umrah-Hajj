# Feature-regression audit — 11.2.0 → 11.3.0 → 11.4.0 → 11.4.1

Method: `git` diff of routes (`app/**`), tab layout, the More-tab tool list (`vault.tsx`), Settings string usage, and
store actions between tag **v11.2** (`3ca5a97`, vc15), **11.3.0** (`dc70043`, vc16), **11.4.0** (`dc64b81`, vc17) and the
current 11.4.1 branch. Result: **no screen, tool, setting, or store action was removed** at any step — the app only
gained features. The user's "removed features" impression traces to two visual changes, both addressed below.

## Routes (screens)
| | count |
|---|---|
| v11.2.0 | 46 |
| 11.3.0 | 48 (+walkie, +call surfaces) |
| 11.4.0 | 49 (+linked-networks, +image-credits) |
| 11.4.1 | 49 + Requests inbox & foreign-thread (new) |

Removed screens 11.2→11.4.0: **none** (`comm -23` empty). Added: `walkie`, `image-credits`, `linked-networks`.

## More-tab tools (vault.tsx)
25 tool ids in v11.2.0; the **same 25** in 11.4.0 — identical set, nothing dropped (settings, radio, hajj_companion,
fiqh_notes, profile, group_roster, permit_notes, lost_card, sign_ocr, qr_pairing, friends, take_me_back, heat_medical,
phrase_cards, hajj_guides, lost_and_found, safety_taxis, money_tools, crowd_timings, journal, hotel_template,
offline_content, permissions_guide, elderly_mode, trip_pass).

## Settings & stores
Settings string references grew 40 → 55 (more options, none removed). No store action present in v11.2 is missing now.

## The two real causes of "features look missing", both fixed in 11.4.1
| # | Cause | Since | Fix in 11.4.1 | Status |
|---|---|---|---|---|
| 1 | **`MoreSection` collapsed by default** on Radar and Tawaf hid ~ secondary actions behind a "More tools" row. | v11.2.0 | `MoreSection` now **defaults expanded** so every action is visible; the collapse control stays for users who want a calmer screen. | **Fixed** |
| 2 | **Tab order changed** (Radar was the first tab in 11.2; Chats is first since 11.3). Home felt "moved". | 11.3.0 | Intentional (WhatsApp-style Chats-first). Documented; not a removal. | By design |
| 3 | **Linked networks buried** under More → Radio check. | 11.4.0 | Direct entries added on the More tab and in Settings (plus the existing path). | **Fixed (this build)** |

## Feature table (visible/working)
| Feature | 11.2.0 | 11.3.0 | 11.4.0 | 11.4.1 |
|---|---|---|---|---|
| Offline mesh chat (BLE/Nearby/LAN) | ✅ | ✅ | ✅ | ✅ |
| Radar / Tawaf / Ziyarah / Guide | ✅ | ✅ | ✅ | ✅ visible (MoreSection expanded) |
| Walkie-talkie + call screens | — | ✅ | ✅ | ✅ |
| Onboarding + guided setup | — | ✅ | ✅ | ✅ (+ linked-networks disclosure) |
| Premium themes, Islamic splash | ✅ | ✅ | ✅ | ✅ (Islamic pass pending) |
| Same-name tags, share-internet, battery saver, lost-member | — | ✅ | ✅ | ✅ |
| Share-a-message signed links | — | ✅ | ✅ | ✅ |
| Linked networks (9) + failover | — | — | ✅ (OFF default) | ✅ (ON default + opt-out) |
| Foreign contact requests (accept/decline/block) | — | — | — | ✅ (backend + tests) |
| Foreign message view/reply/delete | — | — | — | ◐ backend done; UI in progress |
| Islamic design pass | partial | partial | partial | ◐ in progress |

Legend: ✅ done · ◐ in progress · — not present.
