# Hajj & Umrah Offline Chat 11.3.0 (versionCode 16) – upgrade notes

Package `com.smartpathapps.umrahoffline` · branch `v11.3` · **TEST ADS build, not for Play.** No AAB, no production-ads build until Mehboob says "just build final".

## New
- **Guided first-run setup**: language → safety → permissions explained → profile (photo, name, role, Large text switch, phone, room) → set up your group (Create / Join by QR / Later). Lands on Chats.
- **Intro** with Makkah and Madinah photos (credits on the Image credits screen).
- **Walkie-talkie screen**; **in-app offline calls** with an always-visible Call button and `tel:` fallback.
- **Same-name tags** so two "Ahmed"s in one group are told apart.
- **Share my internet** + a bridge indicator chip; **battery saver**; **lost-member alert**.
- **Share a message outside the app**: long-press a group text → sealed, signed `umrahoffline://msg` link (7-day expiry, opens only for members of that group; tampered/expired/foreign links are refused with a clear message).

## Changed
- Tabs: **Chats · Nearby · Umrah · Places · More** (Chats first; "Radar" and "Walkie" labels gone).
- Chats header rebuilt (one-line title and subtitle, search + ⋮ menu, floating New group button, centred Join a group).
- Status line is now one calm chip with an "Aa" large-text switch (no dark red bar, no yellow ELDERLY pill).
- Test microphone and speaker moved to Settings.
- System-wide design pass: borderless tonal cards, 16 dp corners and spacing, min 11 pt type, sentence-case English, plainer titles, raised theme surfaces (all themes AA). See `DESIGN_PASS.md`.
- All "radar" wording removed from user-facing text in 26 languages; deep-link alerts translated.

## Mesh hardening
- 1,000-phone crowd simulator + tests; message retry backoff 15 s → 30 s → 60 s with jitter (SOS unchanged); own-group relay suppression after 4 copies; crowd tracker prune at most once per second. Results and deferred items in `MESH_HARDENING.md`.
- External model reviews (Claude, Gemini, DeepSeek, ChatGPT, Perplexity) did **not** happen: the OpenRouter key has a $0 limit. Mehboob is collecting them by browser; they will be merged in a follow-up.

## SMS policy (decided 24 Nov 2026)
- Mehboob: "SMS is very expensive." SMS stays an **SOS-only, user-confirmed last resort**: the SOS screen opens the phone's SMS composer with the alert filled in, and the user taps Send. The app never sends SMS automatically and does not use SMS for normal group messages. No `SEND_SMS` permission.
- Free routes come first: our mesh, the internet bridge, then (future) Meshtastic radio, Telegram and Nostr bridges. See `BLUETOOTH_APPS_SURVEY.md`.

## Not in this build
- LoRa / Meshtastic groundwork (slipped to 11.4; design in `BLUETOOTH_APPS_SURVEY.md`).
- Offline join by 6-digit code, NFC/Nearby tap-join, "Share this app offline" guide (designed, deferred).
- Device runtime test on the OnePlus and an independent review are still pending.
