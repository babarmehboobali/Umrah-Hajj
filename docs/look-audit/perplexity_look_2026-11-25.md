# Perplexity look audit — 2026-11-25 (PKT)

Thread: https://www.perplexity.ai/session/99d8c9fd-714c-417b-9827-0a2fcc910d7d

The user (t302u) asked Perplexity to audit the final look and help improve it. Recommendations below were applied on `release/11.4.2` **without** the 11 security fixes from `docs/AUDIT_11.4.2.md` (still waiting on the user). The "Hajj & Umrah" tab name is kept (t301u); Perplexity's "Guide" rename was rejected.

Palette, identity, and "no ads on sacred or SOS screens" are unchanged.

## Decisions

| # | Recommendation | Decision | Why |
|---|---|---|---|
| 1 | Connection status pill: three states ("Nearby chat is off" + Turn on; "on · No phones connected"; "on · N phones connected"), 48 dp / 16 sp; replace LIVE with Connected / No connection / Last seen HH:MM; thread header "0 nearby · 4 members", two lines, no truncation | **Applied** | Quick win, clearer than "Offline network off", uses real mesh/peer counts. |
| 2 | SOS: "Emergency help" / "Alert your family nearby"; reachability line before the button; "Send SOS to my group" 64 dp #B91C1C / #F2EEE6; legal disclaimer; hide or disable empty close-family row; "Bluetooth or local Wi-Fi"; "Show my details to security" 56 dp opening a full-screen card (Arabic first at 26–28 sp); replace "Address: —" with an edit prompt outside the card; progress states after send when the data exists | **Applied** | Safety-critical copy and contrast. Progress uses existing SOS/ack data only — no invented states. |
| 3 | Tabs: keep "Hajj & Umrah" (not "Guide"); no shrink-to-fit; two-line label + taller bar at large fonts; 12 sp medium labels, 24 dp icons; 56×32 selected-indicator pill #2A3D36 behind the active icon; consider a book-style icon | **Applied** (tab name kept as the user asked). Icon: `book-outline` (Ionicons) for the rites tab. |
| 4 | Urdu Umrah steps: scroll selected chip fully into view on entry/locale change, 16 dp edge room (or a disclosure row); share line as a sentence; isolate numbers/Latin as LTR runs inside RTL rows | **Applied** | Both the auto-scroll and the "Step N of 7 · …" disclosure; share line rewritten; LTR isolation for digits/Latin. |
| 5 | Chat thread: sort by timestamp, newest nearest the composer; pending "Waiting for connection" 13 sp #CFC8BA; "Delivered" only on a real ack, otherwise "Sent to a relay"; quick-reply chips min 48 dp / 8 dp gaps | **Applied** | Verified sort (reversed order was seeded/display, not a data bug); status copy only reflects real ack/relay data. |
| 6 | Linked networks: "Available" / "Not available in this version"; unavailable rows get a non-interactive "Not available yet" (no toggle); intro sentence; drop 1B+/1M+ counts; keep default-on for available networks | **Applied** | Honest about which links actually work (BitChat only, as already disclosed). |
| 7 | Umrah guide during a session: compact 48 dp "Umrah in progress" + Pause (replace big Start); "+ Complete round" only filled primary (emerald, #0F1A16, 64 dp); Undo outlined 48 dp secondary, disabled at 0; Reset in a 48 dp overflow with confirmation; "Hide options" / "Sound & counting options"; TalkBack "0 of 7 rounds completed", announce on change | **Applied** | Reduces visual noise mid-session without changing the counter logic. |
| 8 | Language: Settings shows a 56 dp "Language · English" row opening a searchable picker (full-width 56 dp rows, 18 sp native name, checkmark, search native + English); replace β with localized "Translation in progress"; theme names wrap to two lines at 14 sp | **Applied** | Fixes the language-chip wall and truncated theme names noted in DESIGN_NOTES. |
| 9 | Places: persistent "Place name" label, placeholder "e.g. Gate 79 shoe rack", 56 dp field, labelled "Add photo" 48 dp, full-width save; "G" → "Ground", "1F" → "Floor 1" | **Applied** | Form fields were undersized and used jargon. |
| 10 | 56 dp "Emergency help & lost card" row on Chats and first in More (#F87171 icon, #1A2A24 surface); group More into "Safety & group" / "Pilgrimage tools" / "App settings" with shorter labels | **Applied** | SOS was too many taps away from Chats. |
| A11y | Red buttons #B91C1C; input borders #8FB8B0 where the border marks a control; body 18 sp on primary screens; 48 dp minimum targets (Reset, header icons, overflow, camera, Aa, quick replies); no label shrinking at 200% text | **Applied** where those components were touched. Body text raised to 18 sp on the redesigned screens (status, SOS, chat status, settings rows). A full 200% audit of every legacy screen is **deferred** (scope). |
| RTL | Localize `chatsRequestsSub` in all 25 locales (Urdu given); check the tab bar isn't double-reversed; consider "آس پاس" for Nearby in Urdu | **Applied** (`chatsRequestsSub` + Urdu Nearby "آس پاس"). Tab bar uses the platform's RTL (no extra `row-reverse` on the bar itself). |

## Deferred
- A complete 200% Dynamic Type pass over every screen that was not in this look pass (Tawaf duas list, guide, pack manager, etc.).
- Pixel-exact phone screenshots (these are web renders; the radar canvas and Kaaba mark stay stubbed on web).
- Perplexity's "Guide" tab name — rejected; the user asked for "Hajj & Umrah".
- The 11 security fixes in AUDIT_11.4.2.md — waiting on the user.
- Shorter labels on every More-tab row — existing translated titles were kept so we would not ship English-only shorter names in 25 locales.
