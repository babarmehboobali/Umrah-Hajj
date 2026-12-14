# Two-phone test checklist (friend chat, P0) — Hajj & Umrah Offline Chat 11.7.1 / RoamMesh 1.2.1

Use two phones (A and B) with the NEW build on both. No group on either phone. Bluetooth + Location on.
Mark each step pass / fail and send a screenshot or screen recording of any failure.

## 1. Friend without any group
1. Both phones: no group joined (leave/delete test groups first).
2. A: Nearby / People nearby → B shows up (as Guest-#### or B's chosen nickname) → tap **Add**.
3. B: Requests → A's request shows A's **real name** → **Accept**.
4. Both phones: Chats shows the other person as a row with "Friend added" — with their real name, not Guest.
5. A: open the chat → type "test 1" → clock, then one tick, then two ticks within a few seconds.
6. B: "test 1" arrives; reply "test 2"; A receives it.

## 2. Handshake across Nearby id rotation
7. A sends a request to B, then **A force-closes and reopens the app** (its anonymous Nearby id changes).
8. B accepts. → A still becomes friends with B (within ~20 s while in range), and both can chat.

## 3. Restart in the middle of the handshake
9. A sends a request; **B force-closes and reopens**, then accepts from Requests.
10. A becomes friends; chat works both ways.

## 4. Offline queue, then delivery
11. Move B out of range (or turn B's Bluetooth off). A sends "queued 1", "queued 2" → both show a **clock** (not a tick).
12. Bring B back / Bluetooth on. Within ~1 min both messages arrive on B in order; A shows two ticks.
13. Force-close A while a message is still queued; reopen → the message is still queued and is delivered later.

## 5. Blocked user
14. B blocks A (Friends → A → Block). A sends a message → B shows nothing; A never gets two ticks.
15. B unblocks A → new messages arrive again.

## 6. Name shown after accept
16. After accepting: Nearby shows the friend by real name with a **Message** button; the chat header and Chats row
    show the real name; if the friend changes their profile name and sends a message, the new name appears.

Privacy check: a stranger (not a friend) must never see your real profile name in People nearby.

---
# 11.9.0 additions: Smart Courier (Hajj 11.9.0). Three phones A, B (relay) and C, same app version or one of each app.
1. Open the app on all phones: no crash, Chats / Nearby / SOS open normally (release build). SOS is one tap and shows no ad; Qibla/prayer/sacred screens show no ad.
2. Connection Status (and Radio Diagnostics) shows the "Smart Courier" card: switch OFF by default, "Encrypted frames held 0". In Arabic/Urdu the card is mirrored; at 200% font size nothing overlaps.
3. On B: turn on community relay (Settings), then switch Smart Courier ON. Status reads "On".
4. A and C are friends (11.9.0 on both) but out of direct range; B is in range of both. A sends a message: C receives it, A shows the double tick. B never shows the text; B's "frames held" can go up for a few minutes.
5. Turn B's switch OFF: held frames go back to 0 at once. Public Nearby posts are never carried.
6. Low battery (<30%, not charging) on B: status shows "Paused".
7. A friend still on 11.8.0 (or 11.7.1) still chats with a 11.9.0 phone in both directions (classic route).
8. Edit a message while the friend's phone is far away/off: alert appears, the edit stays on your phone.
9. Remove ads +6h still works (button greys out with "No ad available, try later" when no ad is loaded).

## Range defaults and first-launch notice (t554u/t555u)
R1. Fresh install, finish onboarding: the "Range features are on" strip appears above the tabs; Chats/SOS stay visible and usable under it. SOS is one tap and shows no ad.
R2. The strip lists Internet bridge, Community relay and Smart Courier, each ON, each with its own switch; one tap turns it off. "Turn all off" switches all three off and closes the strip; "OK" closes it. It does not come back after restart.
R3. In Arabic/Urdu the strip is mirrored; at 200% font the text scrolls inside the strip and the two buttons stay visible.
R4. Settings has a "Range & relay" section with the three switches and the Smart Courier card; Connection Status shows each feature On/Off and "Encrypted messages carried for others now" (a number that changes live).
R5. Upgrade from the previous version with community relay OFF: it stays OFF after the update and the strip still shows once; Smart Courier is ON.

## Simplify, connect, add members, visibility, cross-app (t561u-t569u)
S1. Bottom bar shows three tabs: Chats, SOS, Settings (plus Hajj & Umrah in the Hajj app). SOS icon in the Chats header opens the SOS card in one tap. In Arabic/Urdu the bar is mirrored; at 200% font nothing is cut off.
S2. Settings > Advanced is collapsed; opening it shows range & relay, connection status, radio check, linked networks (adults), permissions guide. Nearby / Places is reachable from Settings.
C1. Two phones in the same group, 1 m apart, both Bluetooth + Wi-Fi + location on: within about a minute Connection Status shows 2 members in range and Bluetooth links above 0. Switch one phone's Wi-Fi off and on: it reconnects without restarting the app.
C2. Two phones NOT in the same group: Connection Status says in plain words that the phones must be in the same group.
G1. Admin: Group info > Add members > tick two friends > Add. Each friend gets the group without a QR. The friend sees "You were added to <group> by <name>" with a Leave button; Leave removes the group.
G2. A non-admin member has no Add members button. A BitChat/Nostr contact is not listed.
G3. A friend on the previous version receives the normal readable invite (link + store link).
G4. Create a group with friends saved: the choice "Choose friends / Show QR" appears; both paths work.
V1. Settings > Visible to others: Everyone nearby is the default. Friends only: the phone's name disappears from other phones' Nearby list; a friend can still message it. Hidden: not listed at all and the online dot is off in the group. With relay still on, a Hidden phone keeps carrying other people's encrypted messages. SOS from a Hidden phone still reaches nearby phones.
V2. The first-launch notice shows the Visible to others choice.
X1. Two-app field test: phone A has RoamMesh, phone B has Hajj (RoamMesh), phone C has RoamMesh, B between A and C out of A/C range. A's SOS reaches C through B; B shows the "carried for others" counter going up. Turn B's relay off: counter 0.

- [ ] Tap a person from chat header, group sender, roster, Nearby, Friends, Requests: profile opens; Message/Add friend/Mute/Block/Report work; admin sees Make admin/Remove.
- [ ] Admin deletes a message in a group: it disappears for members offline→online; non-admin cannot.
