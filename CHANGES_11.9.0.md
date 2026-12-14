# Hajj & Umrah Offline Chat 11.9.0 (versionCode 28)

Base: 11.8.0 (vc27, feb6303). 11.9.0 adds the **Smart Courier** relay and three small fixes. Crypto, storage and the SOS paths are unchanged from 11.8.0.

## Range features ON by default (owner decision t554u/t555u), safe and transparent
- Internet bridge, community relay and **Smart Courier** are ON by default for new installs and for upgrades where the user never turned them off. An explicit OFF saved by the user is kept. 
- Safety limits unchanged: pause below 30% battery (unless charging), own traffic and SOS never evicted and SOS has priority, 6-hop cap, 20-minute expiry, max 8 foreign frames held, strangers from BitChat/Nostr cannot add friends or trigger SOS. "Maximum range" (battery heavy) stays OFF by default. Group mailbox is ON for new installs.
- First-launch notice (inline strip above the tabs; not a pop-up and never covers SOS), in all 26 locales: explains the three features in plain words, says only encrypted messages are carried and this phone cannot read them, one switch per feature, "Turn all off" and "OK". Shown once to new installs and once after the update.
- Settings has a **Range & relay** section. Connection Status lists which range features are on and shows the live number of encrypted messages this phone is carrying for others (community relay + courier).

## Smart Courier (details)
- Opted-in phones carry friends' end-to-end encrypted DMs and sealed delivery receipts to phones that are out of direct range ("friend_carry" channel): max 6 hops, 20-minute expiry, at most 8 foreign frames held, 4 handoffs per frame, paused below 30% battery (unless charging), never evicts our own traffic or SOS, SOS keeps priority, no internet, no public room posts / media / requests / SOS / reset receipts.
- Needs "community relay" on (this app has no Kid mode). Turning it off deletes carried frames.
- Sending: a friend who advertised `carry` (sealed capability advert, 1.4.0+ phones) gets DMs/receipts on the courier first; every third retry, any failure, and every friend on 11.8.0 / 11.7.1 uses the classic Nearby route as before. The wire format of the 11.8.0 ratchet DMs is unchanged.
- Smart Courier card on Connection Status and Radio Diagnostics (switch, frames held, real radio-link counts). Strings are in all 26 locales (machine translated, no human review); RTL mirrored; no fixed line heights (works at 200% font scale).
- Radio handoff accounting (a frame counts as handed over only when a link accepted it) and a serialized DTN flush.

## Small fixes
- Edit: if the friend's phone cannot be reached, an alert says so (the edit stays on this phone).
- A delivered message can never be downgraded (not even to failed).
- Stricter friend-DM parsing: empty id, or a body with both legacy and v3 payloads, is rejected.

## Deliberately NOT included (from ChatGPT's 1.4.0 candidate review)
Capability-4 bound adverts, fail-closed storage + blocking recovery screen, the atomic-write rework and the removal of the automatic session reset (these failed 14 existing tests and removed lost-session recovery). They are planned as a separate update after fixes.

## Unchanged
Ads: no ads on sacred or SOS screens, "Remove ads +6h" (+6 h per rewarded video, stacks to 24 h, greyed out with "No ad available, try later"), AdMob IDs. SOS stays one tap. Permissions unchanged. allowBackup=false, SQLCipher, X3DH + Double Ratchet unchanged.

## Added after the first candidate (t561u-t569u)
- **Simpler app.** Main screens are now Chats, SOS and Settings. Technical screens (range & relay, connection status, radio check, linked networks, permissions guide) moved to Settings > Advanced (collapsed). A small status line stays in Chats; SOS is one tap from Chats and from its own tab. Nearby/Places moved under Settings. No "mesh", "DTN", "ratchet" or "capability" in the main screens, in all 26 languages (see the translation caveat below).
- **Connecting found phones.** Root causes found in the native code: after about 105 s the retry gave up while a phone stayed "found" (found 2, connected 0), a half-finished request could stay stuck forever, only the first discovered phone was retried, an "already connected" answer was ignored (link never counted), BLE scanning stopped when the own id was unknown, and only the lower id ever started a BLE link. Now: the lower id asks first (names break ties), the other side joins after a short grace, retries never stop (capped back-off with jitter), stuck requests expire after 30 s, every found phone is retried, already-connected links are adopted. Connection Status counts phones seen on the radar and shows plain-words next steps when there are 0 members. Note: "0 known members" can also mean the phones are not in the same group (different key); both phones must share the group.
- **Add members from friends (WhatsApp style).** Group creator or admins pick verified friends with checkboxes; the group key goes over the end-to-end friend chat (queued, retried until the delivery receipt arrives). The friend gets "You were added to <group> by <name>" with a Leave button. Creating a group offers "Choose friends" or "Show QR". People from BitChat/Nostr can never be added; the QR/link path stays for non-friends. A friend on an older version sees the normal readable invite with the link.
- **Cross-app carrying.** RoamMesh and Hajj use one shared relay service id, BLE id and frame format, so each carries the other's SOS, group, friend and bridge frames (encrypted only; opt-out, battery limits, SOS priority, transparency counter unchanged). Future SmartPath apps can join. Under-18 exclusion exists only in RoamMesh (Hajj has no age model).
- **Visible to others** setting: Everyone nearby (default), Friends only, Hidden. Friends only / Hidden: no name or profile on public Nearby, phone not in nearby/people lists; Hidden also turns off the online flag in group hellos. Independent of relaying (a hidden phone can still relay anonymously). SOS always broadcasts. Shown in Settings and in the first-launch notice, plain words in 26 languages.
- Accept/receipt fixes (see earlier sections) and tests for them.

## Known limits
- New strings are machine translated (no human review). A few Hajj-only secondary screens (hotel template, agency, error screen, haram note) still use the word "mesh" in some languages.
- The connectivity fix has not been tested on real radios. Needs the two-phone field test in TEST_CHECKLIST.md.
- Friend-add via QR works only between 1.4.0/11.9.0 phones.

## Tests
Jest: 1141 tests (1138 passed, 3 skipped). New: connectPolicy140, crossAppRelay140, ux140 and the accept/receipt tests. `tsc --noEmit` clean.

## Gap-audit additions (after the first test APKs; need a rebuild to ship)
- Friend internet fallback now also works for a plain 1:1 friend with no shared group: if the radio session has not started yet (cold start) it is started first (the solo/relay-only session already carries the internet bridge). Still respects the user's radio-off switch.
- Chats: the one-line smart hint (Bluetooth off, Location off, permission refused, battery saver, friend not in range, "Ask <name> to open the app") also shows above the Requests row and opens the Network screen.
- Chats: the Requests row is stacked above the list (defensive fix for the Status "+" overlap; the original screenshot could not be read).
- Release notes (en/ar/ur) and the Data Safety / Privacy wording now cover the Network screen, online status and friend messages over the internet.
- Tests: gap140.test.ts (scope contracts and the no-group friend bridge).

## Final additions (t600u–t612u)
- Chats: WhatsApp-style bubbles, New chat button, Friends persist, Matrix test row hidden.
- People nearby shows everyone with Add friend → Accept → Message (no group needed). Presence announces the display name under Everyone (Data Safety / Privacy wording: display name is shared with nearby devices).
- Group info: add members from friends ("You were added" notice, Leave).
- Admin delete for everyone: signed (Ed25519 roster key) tombstone, verified against the group's explicit admin list; forged/non-admin deletes are ignored. Carried by relay / courier / internet bridge; message text is wiped ("This message was deleted by admin" / "You deleted this message").
- Internet bridge / mesh is ON by default on a fresh install and on upgrade from the previous version unless the user explicitly turned it off (explicit-opt-out marker).
- Profile screen: tapping any person (chat header, group sender name/avatar, group member list, Nearby, Friends, Requests) opens a WhatsApp-style profile: avatar, name, about, online/nearby/last seen, safety number + QR, Message / Add friend (Friends ✓) / Mute / Block / Report, groups in common; admins also get Make admin / Remove from group.
- Gemini review: no code adopted verbatim; RLNC swarm engine deferred to the next minor version.
- Tests: see commit message / final report. `tsc --noEmit` clean.

## UX redesign (t614u/t615u, from the ChatGPT UX spec)
- Bottom tabs: Roam = Chats, People, SOS, Settings. Hajj = Chats, People, Hajj & Umrah (guides hub), SOS, Settings. Settings stays a visible tab; the header avatar in Chats opens My profile.
- People tab: Nearby | Friends | Requests (friendship is independent of groups). Chats: filter chips All/Unread/Friends/Groups, QR button, profile avatar, New chat FAB.
- Settings: the 12-section tree in spec order (My profile, Privacy & security, Connections & mesh, Notifications, Walkie-talkie, Appearance, Language, Battery & data, Storage, Remove ads, Help & support, About). Every toggle (courier, relay, bridge, multi-hop/advanced, visibility, battery, walkie prefs, ads) lives only in Settings; relay/bridge/mailbox are under Connections > Advanced.
- Group chat and Group info carry no settings cards: walkie-talkie is a mic icon in the group header; Group info shows one small "carried for others" line.
- Bubbles: 82% max width (78% incoming group), 64 dp min, 12/9 dp padding, 16 dp radius, 16/22 sp text, 11 sp time, 13 sp sender name. Design tokens in src/theme/designTokens.ts.
- Not applied (conflicts): Settings as a dedicated tab is kept (spec had it behind the avatar); internet bridge stays ON by default (spec said off); Hajj tab label stays "Hajj & Umrah" (earlier user request) instead of "Guides"; the walkie-talkie opens the full walkie screen rather than a bottom sheet; separate Radios/Visible-people counters and a "Relayed" tick state need engine work (planned).

## Design-board match (t615u)
- Green identity: light theme by default on a fresh install (follows the phone via Appearance > System; dark mode supported). Green app bars on Chats, People, Settings, Guides and chat headers; light-green outgoing and white incoming bubbles on a chat wallpaper.
- Chats: "Mesh active / Nearby N" pill under the header (tap = diagnostics), green New chat button.
- People: "N nearby phones" card with a scanning line, Nearby / Friends / Requests.
- Group info: Message / Walkie-talkie / Search / Add quick actions, red outlined Leave group.
- Profile: My QR row on your own profile (opens your friend QR).
- SOS: one big red circle (no ads on this screen).
- Settings > Connections: the Mesh & Connectivity toggles are open by default.
