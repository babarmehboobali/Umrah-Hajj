# Hajj & Umrah Offline Chat — look audit (11.4.2 branch, 2026-11-25 PKT)

## How these screenshots were made
- No emulator: the app was exported for **web** (`expo export --platform web`, `EXPO_PUBLIC_UMRAH_DEMO=1`) from a throwaway
  worktree (`/workspace/tmpw/hajj-web`, not committed) with native-only modules stubbed (AdMob, the mesh radio module,
  Skia) and react-dom / react-native-web resolved from a scratch folder. Rendered in headless Chrome (Playwright) at a
  **412×915 dp phone viewport, 2× density**, in **English (`en-*`)** and **Urdu, RTL (`ur-*`)**.
- Demo state was seeded into storage: one group "Khan family" with 4 messages, onboarding done, profile "Bilal".
- **Caveats (web vs. phone):** the radar canvas (Skia) is blank, the Kaaba mark shows a placeholder icon, ads are hidden,
  headless Chrome has no Tamil font (the தமிழ் chip shows tofu — the phone has it), and native RTL mirroring on Android
  may differ slightly from the web render. Treat these as layout/typography/colour references, not pixel-exact phone shots.

## Files
`{en,ur}-00-onboarding`, `-01-chats`, `-02-chat-thread`, `-03-hajj-umrah-tab`, `-04-radar`, `-05-sos`, `-06-places`,
`-07-more`, `-08-settings`, `-09-linked-networks`, `-10-requests`, `-11-guide` (the `/guide` route redirects to Chats on web).

## Theme (default dark "Madinah night", `src/theme/tokens.ts`)
| Token | Hex | Use |
|---|---|---|
| bg | `#0F1A16` | screen background (deep green-black) |
| surface / surfaceElevated | `#1A2A24` / `#22342E` | cards / raised cards, chips |
| border | `#2A3D36` | dividers (cards have no outline, `cardBorder: 0`) |
| gold (primary/accent) | `#D9C3A0` | primary buttons, selected chip, active tab |
| emerald (success) | `#5FB58A` | live/online, switches on, "Round done" |
| cyan | `#8FB8B0` | secondary accents (Everyday & Travel mode tint) |
| amber (warning) | `#D9A55B` | offline dot, warnings |
| danger | `#C93C3C` | SOS |
| textPrimary / Secondary / Muted | `#F2EEE6` / `#CFC8BA` / `#A39E92` | text |
| inkOnGold | `#0F1A16` | text on gold |
Other themes: Kaaba black, Haram stone, light, elderly high-contrast (black + `#FACC15`).

## Type, spacing, shape
- Type scale (1.2 ratio): caption 13/18, body 16, bodyLarge 18, title 22, display 28; weights 400–700; system font
  (Roboto on Android); **Amiri** (bundled, OFL) for Arabic display text (duas, show-to-police card).
- Spacing: 4 / 8 / 16 / 24 / 32 (xs…xl). Radius: 8 / 12 / 16 / full. Min tap 48 dp (elderly larger).
- Tab bar: 5 tabs (Chats, Nearby, **Hajj & Umrah**, Places, More), 11 sp bold labels that now shrink to fit (t301u).

## Components
`Screen`, `AppHeader`, `SectionTitle`, `PrimaryButton`, `SecondaryButton`, `IconButton`, `Card`, `EmptyState`, `ListRow`,
`Badge`, `KeyboardSafeView`, `MoreSection` (`src/components/ui`), plus `LanguagePicker` (chips), `RadarControlCard`,
`StatusBanner` ("Offline network off" pill), `ThemePicker`, `BannerAdSlot`, `RemoveAdsCard`, `SosAlertOverlay`, chat
bubbles/composer with quick replies, `Avatar`.

## What I noticed (for the Perplexity review)
1. **Untranslated English in Urdu:** the "Requests from linked networks" subtitle ("Accept, reply or block people from
   other apps") and the chat preview stay English in `ur-01-chats`; check that key in all locales.
2. **Truncated theme names** in Settings (`Madinah…`, `Kaaba black …`) — allow 2 lines.
3. **Tawaf step chips** scroll off the right edge with no hint (`03`): add a fade or "Step 3 of 7" dots.
4. **"Offline network off"** pill on every screen reads like an error; with the 11.4.2 default the radio is on after
   onboarding, so on a phone it should read "Offline network on" — check copy/colour for the relay-only state.
5. Chats with one group feels empty: there's room for a "Nearby phones relaying: N" line or the SOS shortcut.
6. RTL: Urdu layout mirrors correctly on web (tabs, chips, settings). Bubble alignment in the Urdu thread keeps sent
   messages on the left — confirm on a phone that "mine" sits on the expected side for RTL readers.
