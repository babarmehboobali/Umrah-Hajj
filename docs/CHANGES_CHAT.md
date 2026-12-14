# RoamMesh 1.1.3: WhatsApp-style chat, offline (branch `feat/platinum-ui`)

This branch sits on top of 1.1.2 (`5f286f1`). The full feature-by-feature comparison is in `docs/WHATSAPP_GAP.md`.
Everything here works with no internet: over BLE, Wi-Fi Direct/Nearby, LAN, or the store-and-forward mesh.

## What's new for users
**Chats list**
- Pin up to 3 chats.
- Archive chats. They go to their own "Archived (n)" row, and search still finds them.
- Mark a chat as unread (shows a dot).
- Swipe actions: pin or mark unread from the start edge, archive from the end edge. The same actions are also in the long-press menu.
- "Draft:" previews for unsent text.
- New previews for polls, stickers, view-once photos, live locations, videos and documents.
- A status strip at the top.

**Global search** (menu → Search all chats):
- Searches every message stored on the phone.
- Tabs: All, Starred, Media, Links, Docs.
- Matches are highlighted, and tapping a result jumps to that message.

**In a chat**
- **Reply privately** to a group message. It opens the 1:1 chat with the quote attached.
- **Pin for everyone**. In 1:1 chats either person can pin. In groups, only admins can pin when the group has admins; in older groups without admins, anyone can. The banner shows "Pinned by …".
- **Polls**: single or multiple answers, results update live, and you can change your vote.
- **Stickers**: 24 built-in emoji-art stickers. The emoji panel now has 7 categories plus Recent.
- Big emoji: a message of 1–3 emoji only is shown large.
- **View-once photo**: a toggle in the photo preview. The photo opens once and is then wiped from the receiver's phone. The sender sees "Opened".
- **Live location** for 15 min, 1 h or 8 h, updated every minute, with a Stop button.
- **Video**: clips up to 3 MB (about 30 s), from the camera or gallery, with trimming in the picker.
- **Documents**: any file from the phone. Files up to 36 KB go inline; anything bigger, up to 3 MB, is sent like video.
- Per-chat **wallpaper**: 8 presets, each with a Dark and a Daylight variant.
- **Export chat** as a .txt file through the share sheet.
- **Block / Report** in 1:1 chats:
  - Block hides that person's messages and notifications on this phone.
  - Report saves their last 5 messages on the phone and blocks them. Nothing is sent unless you tap "Send report now", which opens e-mail.
- **Drafts** are kept for each chat.
- Media, links and docs for one chat, from the chat menu.

**Status**: 24-hour text statuses on 8 coloured backgrounds, shared with your group over the mesh.
- Shows who has seen your status.
- Seen receipts follow your read-receipts privacy setting.

## Wire compatibility (old versions, the Hajj app, BitChat)
| Feature | Carried as | What an older app does |
|---|---|---|
| Poll | `chat` + `poll` meta; fallback text is the question with numbered options | Shows the poll as text |
| Vote | `chat_ctrl` `k:'vote'` | Ignores it (its parser returns null for an unknown `k`) |
| Pin for everyone | `chat_ctrl` `k:'pin'` | Ignores it |
| Live location | `chat` with a normal `loc` + `live.until`, then `chat_ctrl` `k:'live'` updates | Shows a static location pin |
| View-once | `chat` + `vo` payload; the text is only a localised hint | Shows only "Update RoamMesh to open…". Never shows the picture. |
| Sticker | `chat` + `stk` id; the text is the emoji art | Shows the emoji |
| Video/doc > 36 KB | `chat` + `bulk` announce (name, size, per-file key); bytes travel as encrypted chunks on the native fast `live` channel (direct links only, never relayed, never BLE) | Shows "🎬/📎 name · size" plus a localised update hint |
| Status / seen | `chat_ctrl` `k:'status'` / `'st_seen'` | Ignores it |

- Every new body has `rv: 2`.
- The `chat_ctrl` channel was already ACKed before parsing, so older phones never retry these frames forever.
- The new `chat` fields are extra keys that `parseChatMeta` ignores; a test checks this.
- No new mesh channel was added, and no routing or crypto primitive was changed.
- BitChat and other foreign networks see nothing new; the interop bridges are untouched.

**Security and authority.** All authority comes from the verified `from` of the sealed frame:
- Votes: one ballot per sender, and replacing it is allowed.
- Live updates and stop: author only, never after expiry (8 h cap).
- View-once "opened": only from the recipient, and only for my own photo.
- Media re-send requests: only served by the author, at most once a minute per message, and to 1:1 recipients only.
- Status delete: author only. Statuses older than 24 h, or more than 2 minutes in the future, are rejected.
- Edits, deletes and reactions were already author-only, signed and windowed (1.1.2), and are unchanged.
- Big media is encrypted with ChaCha20-Poly1305 using a per-file key. The key travels inside the already group-sealed or E2E-sealed `chat` body. The nonce is derived from the message id, so a re-send produces identical chunks and partial downloads can resume.
- Received files never get an executable extension (apk/exe/sh/js… are saved as .bin).

**Kid mode**
- Live location, video and files can only go to a parent-approved person in a private chat. The UI blocks the send, and the engine checks again.
- Incoming big-media chunks also pass `kidAllows` because the fast channel bypasses the normal filter.
- Strangers can't reach a child at all; the existing filter is unchanged.

**Elderly mode / accessibility**
- The announcer doesn't read out view-once or file messages.
- All new controls are at least 44–48 dp, with roles, labels and states.
- Swipe actions are mirrored in the long-press menu.
- Layouts are RTL-mirrored.

## Honest limits
- **View-once:** we can't block screenshots or stop a rooted phone from keeping the bytes. In groups, every member's phone receives the photo; each phone opens it once.
- **Video:** there is no transcoder on Android, so clips must be trimmed to about 3 MB. Video moves only over Wi-Fi/Nearby direct links. People who were away tap "Download when nearby" later, while the sender is close.
- **Live location:** updates only while RoamMesh is running on the sender's phone.
- **Status:** text only (photo or video stories would flood BLE). Older versions don't see statuses.
- **Not feasible offline:** GIF search, video and group calls, multi-device/web, and a sticker store.

## Translations
- `src/i18n/chat/en.ts` has 120 keys.
- 25 more languages (ar ur fa ps sd id ms bn tr fr de es ru uz ha sw zh hi ta ml az kk sq bs so) live in `tools/roam/i18n_chat/lines/<lang>.txt`, one string per line in key order.
- To rebuild, run `python3 tools/roam/i18n_chat/lines_to_json.py && python3 tools/roam/gen_chat_i18n.py`. This writes `src/i18n/chat/generated.ts` and fails if any key or `{placeholder}` is missing.

## Code map
- `src/mesh/ChatRich.ts`: pure parsers and authority rules for every new kind.
- `src/mesh/bulkMedia.ts`: per-file AEAD, chunking and bounded reassembly.
- `src/engines/RichChatEngine.ts`: sends, incoming decoration and control handling. It connects to `P2PMeshBridge` through a narrow port with 5 small hooks.
- `src/store/useChatPrefsStore.ts`: pinned, archived, unread, wallpaper, drafts, blocked, reports and recent emoji.
- `src/store/useStatusStore.ts`: statuses.
- `src/features/chat/*`: list ordering, search, export, stickers, emoji catalogue, wallpapers and status colours.
- UI:
  - `src/components/chat/RichBubbles.tsx`, `EmojiPanel.tsx`, `ChatRowSwipe.tsx` and `ThreadModals.tsx`.
  - `app/(modals)/thread.tsx`, `chat-search.tsx` and `status.tsx`.
  - `app/(tabs)/chat.tsx`.

## Native dependency
- `expo-document-picker ~58.0.0` was added (it is already in the shared node_modules). It needs the planned native rebuild.

## Tests
New test files: `chatRich113`, `bulkMedia113`, `chatFeatures113` and `richChatEngine113`, with 44 tests in total. The full suite passes: 94 suites, 816 passed, 3 skipped. `tsc --noEmit` is clean.
