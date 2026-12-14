# Hajj & Umrah Offline Chat 11.7.1 (26) — ported from RoamMesh 1.2.1: fixes from the real-phone test (t509u–t512u)

## Friends can chat 1:1 straight away, with no group
The user reported: "showing nearby but not connecting, and not sending msg, until he is added into the group" and
"if we added as friend we should be able to chat, but it is not chat until added in the group".

Root cause (several gaps in the friend path, none in the group path):
1. **Chats had no row for a friend.** The list showed groups plus DM rows for members of the *active group* only. A
   friend from People nearby (or a QR) had no row, and their incoming messages never surfaced. In a group, the
   person got a group-DM row, so chat "worked only after adding them to a group".
2. **Friends > Message** for an in-range friend pushed `/(tabs)/chat?dm=…`, which the Chats tab never read (no-op).
3. **The friend channel was unplugged whenever "Show me to people nearby" was off**, so a friend who hid could
   neither send nor receive private messages.
4. **Friend messages were one radio broadcast, sent once.** If the link blinked, the message was silently lost.
5. **The friend "accept" answer was sent once and its bookkeeping lived in memory only.** If the requester was out of
   range at that moment, or either phone restarted (the anonymous Nearby id rotates on every start), the requester
   never became friends, and then dropped the other side's messages as "not a friend".
6. **Race:** the request was noted only AFTER the radio send returned, so a fast answer could be dropped.
7. **"Sent" was not honest:** a send that reached no phone (links = 0) looked the same as a delivered one.

Fix:
- Every friend has a row in Chats (opens the private friend chat; unread badge; "Friend added" line on accept).
- Friends > Message always opens the private friend chat.
- Friend chat no longer depends on "Show me to people nearby".
- Hajj only: with no group and community relay off, the radio did not start at all; it now starts when you have friends.
- Store-and-forward: messages stay in an on-disk outbox and are re-sent with exponential back-off from 2 s (±20 %
  jitter, capped at 5 min), for up to 72 h, until the friend's phone sends a **sealed delivery receipt**
  (X25519/ChaCha20-Poly1305, so it cannot be forged). At most 50 waiting messages per friend and 200 per phone: beyond
  that a send is refused with a message, never dropped silently. Ticks: clock (queued, links = 0 is NOT "sent"), one
  tick (handed to a phone), two ticks (confirmed), "!" (gave up after 72 h, tap to retry).
- Handshake: every request carries a random 128-bit **request id**, written to disk BEFORE the radio send (no race).
  The accept answer echoes it and is repeated for 10 minutes until the requester confirms it. The requester accepts an
  answer only for a request id it has on disk (valid 7 days), so it works across Nearby id rotation and restarts, and a
  third phone cannot inject itself as a friend. Answers from 1.2.0 phones (no request id) must come from the very
  Nearby id that was asked. The signed packet still proves who answered (userId is derived from the signing key); an
  existing friend whose signing key differs is ignored (no silent key replacement).
- Incoming messages are de-duplicated by message id on disk (also after a restart or a cleared chat; replays older
  than 73 h are dropped). Messages and answers from blocked users are rejected and get no receipt.
- The friend chat starts the radio if needed (respects the user's off switch).
- Everything stays end-to-end sealed; nothing is ever sent in plaintext.

## Real names instead of "Guest-####"
"Also initially not showing the name of user" / "if added still showing guest name".
- Privacy decision (ChatGPT review): the real profile name is **never broadcast to strangers**. Public presence and
  room messages carry only a nickname the user chose (new `nickOrigin`: generated / custom / unset; the random
  "Guest-####" that 11.7.0 and older stored by default is migrated as generated and never treated as a chosen name). Strangers still show
  as Guest-####; the real name is exchanged inside the signed friend request/answer.
- People nearby shows a known friend by their real name with a **Message** button (the anonymous Nearby id is mapped to
  the friend from verified friend traffic).
- The friend's current name rides on each private message (sealed) and updates the contact, the Chats row and the chat
  header; a newer signed request/ack also updates it. Placeholders ("Member #…", "Guest-####") never overwrite a name.

## Tests
`__tests__/friendDirectChat1171.test.ts`: two phones on a simulated Nearby radio (separate stores, keys and identities).
18 tests: add/accept/DM with no group, room switched off, out-of-range message delivered later, accept after both
apps restarted, repeated ack, Chats friend rows, names (privacy + migration), ACK race, handshake across id rotation
through the request id alone, no friend injection, links = 0 not "sent", outbox back-off / limits / 72 h give-up,
persistent dedup, blocked friend. The first 10 fail on 11.7.0; 7 of the 8 review tests fail on the first 1.2.1 draft.
Full suite: 966 passed, 3 skipped; tsc 0 errors. Two-phone checklist: TEST_CHECKLIST.md.

## Not changed
No ads were added anywhere; SOS stays one tap; group chat is unchanged.
Left for P1: "read" ticks, key-change warning when a friend reinstalls (today their new key is not accepted
silently: re-add them), an opt-in "show my real name in People nearby" switch, richer delivery over more hops.
Limitation: friend messages travel over the local radio mesh (up to 3 hops) only, never over the internet bridge (as
designed for the public Nearby frame). Two friends far apart still need a shared group (which can use the bridge).
