# Declutter plan — Hajj & Umrah Offline Chat v11.2.0

Goal: about 5 primary actions per screen, everything else one tap away under **More**.
No feature was deleted. 8-pt spacing grid, touch targets ≥ 48 dp, sentence case.

Shared building block: `src/components/ui/MoreSection.tsx`. It is a 48 dp "More / Less" row with a chevron.
`accessibilityState.expanded` is set, and the open state is remembered per screen for the session.

## Radar (home tab)
| Before | After |
|---|---|
| Mode switch + profile button | same |
| Status strip | same |
| Radar control card | same |
| SOS · Take me back · **Walkie button (did nothing: "hold-to-talk lives below")** | SOS · Take me back (dead button removed; hold-to-talk stays) |
| Hold-to-talk | same |
| Radar canvas | canvas with zoom row (−, 10/25/50/100/250 m, fit, +), pinch, double-tap fit |
| Pocket-guard pill + Join group chip | **More**; the pocket-guard warning still shows on top when unhealthy |
| Everyday pins (everyday mode) | **More** |
| Crowd guard chips | **More** |
| Members list | same; a row now opens the member profile sheet |
| Viral share card | **More** |

Primary actions: SOS, Take me back, Talk, Radar/zoom, Members.

## Tawaf & Sa'i tab
| Before | After |
|---|---|
| Hajj 5-day link | same |
| — | Umrah timer card (start/pause/laps/finish) |
| 7-step stepper + tip | same |
| Counter card (+1, −1 with confirm, tell group) | same |
| 4 toggle tiles: auto count, haptics, whisper audio, keepsake | **More** |
| Keepsake card | auto-shown at Halq/Taqsir and Completed, or via the More toggle |
| Round duas (play/pause/resume/stop) | same; DuaControls with 48 dp targets |
| Common mistakes | already collapsed |

Primary actions: Timer, Step, +1 round, Tell group, Dua.

## Elderly mode (overlay)
| Before | After |
|---|---|
| Whole-store subscriptions; sensors ran while OFF | single-boolean gate, memo cards, sensors only in the arrow card |
| ALL-CAPS labels | sentence case, high contrast kept |
| — | Replay last message (voice or read aloud) |
| — | Call family (leader / trusted with phone) |

Order: Talk, Replay, Arrow to group, Call family, Timer/laps, SOS.

## Chat list
Header: search, broadcast, mute, new group (4 icons). The list footer has Join another group and Test my voice.
Unchanged: it was already within budget.

## Settings
"My profile" and "Rate the app" were added at the top. "Phones carried in pockets" sits under the radio section, with its hint text.

## Member profile sheet (new)
Avatar, name, role, join badge, last seen, distance + direction, and battery are shown.
Actions: **Call · Message · Walkie**. The medical note appears only when that member opted in.

## Guide, Vault, Ziyarah
Each of these has ≤ 5 primary actions already, so they are unchanged.

# Human-made look (v11.2.0)

| Before | After |
|---|---|
| Near-black teal `#061116` with bright gold `#E5B95C`, neon cyan `#22D3EE` and neon green `#10B981` | Calm deep green `#0F1A16` / `#16241F`, warm off-white text `#F2EEE6`, one restrained sand accent `#D9C3A0`, muted sage `#8FB8B0` and green `#5FB58A`, SOS red `#C93C3C` (white text ≥ 4.5:1) |
| 450 heavy weights (800/900) | 700 at most; body text 400–600 |
| Radius 10/16/22 | 8/12/16 |
| 16 ALL-CAPS labels ("HOLD TO TALK", "EASY ELDERLY MODE", "FOLLOW ARROW TO GROUP"…) | Sentence case in all 18 cased locales ("Hold to talk", "Easy mode", "Follow the arrow to your group"). SOS/QR/BLE/GPS/SIM/ID kept. Turkish/Azerbaijani dotted and dotless i handled. German was written by hand so nouns stay capitalised. |
| `textTransform: 'uppercase'` in 3 places | removed |
| Decorative emoji in UI copy (🕋 🚶 🔒 📍 📷 👋), 182 occurrences | removed; ✓ status ticks kept, and the user's own emoji/reactions are untouched |
| "Walkie" button that did nothing | removed (hold-to-talk is the real control) |

Elderly mode keeps its own high-contrast palette: dark green-black, a yellow accent, a green talk button and red SOS. It now uses sentence case too.

Kept uppercase on purpose: the emergency medical card shown to paramedics ("SAUDI EMERGENCY", "ICE EMERGENCY PHONE").
That card is meant to be read at a glance by strangers.

Not done, to avoid risk without a device test: a new geometric motif asset and per-screen illustrations.
Icons were already consistent Ionicons, so no change was needed there.

Contrast is covered by `__tests__/theme.test.ts`, which checks text, accent, success and SOS against WCAG AA on both bg and surface.
