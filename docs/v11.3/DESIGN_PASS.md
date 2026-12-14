# v11.3.0 design pass – cleaner, calmer, more premium

Goal (from Mehboob): "UX/UI need more clean and premium" and, on the 11.2 Chats screen: "Not professional and no setup properly".
Commits: `ce37beb` (system-wide pass) and `1b9daa4` (Chats, status line, tabs, guided setup, share-a-message).

## 1. The Chats screen – before and after

Before (11.2, OnePlus screenshot, normal font size):

```
┌──────────────────────────────────────────┐
│ ● OFFLINE RADAR ON · 1 phone in r…  [ELDERLY] │  ← dark red bar when any alert, yellow pill
├──────────────────────────────────────────┤
│ Cha        (🔍)(📢)(🔕) [ + New group ]   │  ← title wraps "Cha/ts"
│ ts                                        │
│ 1 phone in rang…                          │  ← subtitle cut off
├──────────────────────────────────────────┤
│  (list or empty state)                    │
│ [▣                                     ]  │  ← "Join another group (QR or invite)"
│   Join another group (QR or invite)       │     icon top-left, text misaligned
│        🎤 Test my voice                    │  ← floating, unrelated to chats
├──────────────────────────────────────────┤
│ Radar │ Umrah │ Walkie │ Places │ More    │  ← chats tab labelled "Walkie", app opens on Radar
└──────────────────────────────────────────┘
```

After (11.3.0):

```
┌──────────────────────────────────────────┐
│ ( ● Offline network on · 1 phone nearby › ) (Aa) │  ← one calm chip; alert = soft red tint; Aa = large-text switch
├──────────────────────────────────────────┤
│ Chats                              🔍   ⋮ │  ← 28 pt title, one line, two quiet icons
│ 1 phone nearby · no SIM needed             │  ← shorter subtitle (26 languages), one line
├──────────────────────────────────────────┤
│  (group list)                              │
│        ( ▣ Join a group )                  │  ← centred secondary pill
│                                       (＋) │  ← floating "New group" button
├──────────────────────────────────────────┤
│ Chats │ Nearby │ Umrah │ Places │ More     │  ← app opens on Chats
└──────────────────────────────────────────┘
```

Empty state (no groups yet): soft gold circle with an outline "people" icon, "No chats yet", one sentence on what a group is, a full-width gold **Create a group** button, a full-width tonal **Join a group** button, and a quiet hint "Works without internet or a SIM card." No borders, no wrapping buttons.

Fixes, one by one (from Mehboob's list):

| # | Problem | Fix |
|---|---|---|
| 1 | Title wrapped "Cha/ts"; subtitle cut | Title on its own row (`numberOfLines=1`, 28 pt), subtitle its own row (`numberOfLines=1`). Search + overflow (⋮) only; broadcast and mute moved into ⋮; a small amber dot on ⋮ shows when notifications are muted. "New group" is now a 56 dp floating button (left side in Arabic/Urdu/Persian/Pashto/Sindhi). |
| 2 | "Offline radar on" in a dark red bar, yellow ELDERLY button | `StatusBanner` is now one 40 dp chip: coloured dot (green on, amber off, red alert) + "Offline network on · N phones nearby · Battery saver". Alerts tint only the chip. Large text is an "Aa" switch (filled gold when on, `accessibilityRole="switch"`). |
| 3 | "Join another group" icon top-left, text misaligned | Removed `flexWrap`, centred pill (`alignSelf: center`), single line, text "Join a group". |
| 4 | Chats tab said "Walkie"; "Radar" tab | Tabs are now **Chats · Nearby · Umrah · Places · More**, Chats first, and the app and onboarding land on Chats. "Radar" wording removed from 31 + 25 strings in all 26 languages (only internal key names keep "radar"). |
| 5 | "Test my voice" floating on Chats | Moved to **Settings → Microphone and speaker** (`src/features/settings/VoiceTestRow.tsx`). |
| 6 | No proper first-run setup | Onboarding is now: Welcome + language → Safety → Permissions explained → Profile (photo, name, role, **Large text switch**, phone, room) → **Set up your group** (two big cards: *Create a group* / *Join a group – scan your leader's QR*, plus *Do this later*). Choosing a card finishes setup and opens that screen directly. If an invite link was opened before setup, the last step instead confirms "Finish setup and you'll join …". |
| 7 | Empty state | See above. |

Font scaling: titles cap at 1.5×, chip text at 1.4×, and every row that must stay on one line uses `numberOfLines={1}`; body text keeps full scaling. Checked by reading the layout at 0.85× and 2.0× font scale in code (no device render yet – see section 4).

## 2. System-wide changes (`ce37beb`)

- **Cards without outlines.** 74 card styles lost their 1 px border and use tonal surfaces instead (raised surface colours in all five themes so cards still separate from the background). The high-contrast theme keeps 1 px outlines (`PlatinumTheme.shape.cardBorder`).
- **One corner radius.** Cards 16 dp everywhere (was a mix of 10/12/14/16/20).
- **One spacing rhythm.** 19 screens moved to 16 dp page padding and 16 dp gaps.
- **Readable minimum type.** No text below 11 pt (23 places were 9–10 pt). Removed wide letter-spacing on small caps labels (13 places) – it read as "template".
- **Sentence case.** 192 English labels changed from Title Case to sentence case ("Join A Group" → "Join a group"); list in `docs/v11.3/sentence_case_changes.txt`.
- **Plain words.** e.g. "Fiqh questions", "Keep the app running (ColorOS / One UI / HyperOS)", "Something went wrong", "Umrah step by step" – in all 26 languages.
- **Hard-coded colours/English removed** from the Chats broadcast sheet (now themed and translated) and deep-link alerts (now translated).
- Contrast: all five themes still pass WCAG AA in `__tests__/themes.test.ts`.

## 3. Image credits

No new images were added in this pass. The Makkah/Madinah intro photos added earlier in 11.3.0 keep their credits on the in-app *Image credits* screen (`app/(modals)/image-credits.tsx`).

## 4. Screenshots

Not included in this build. The release APK is arm64-only and the box emulator is x86_64, so it cannot render this APK. A device run on the OnePlus is the next step: open Chats at the smallest and largest system font sizes and in Arabic, and compare with the "after" sketch above.
