# RoamMesh chat vs WhatsApp — gap audit (Platinum branch, Nov 2026)

Scope: the chat stack in `app/(tabs)/chat.tsx`, `app/(modals)/thread.tsx`, `src/components/chat/*`,
`src/mesh/ChatControl.ts`, `src/mesh/ChatModel.ts`, `src/engines/P2PMeshBridge.ts` (chat / chat_ctrl / voice / photo /
media_hd channels), `src/store/useChatStore.ts`, `src/store/useMeshStore.ts`.

Transport reality that drives every verdict below:
* **BLE mesh**: ~1–5 KB/s effective, multi-hop (≤4 hops), store-and-forward. Good for text, controls, small photos and short voice.
* **Nearby Connections / Wi-Fi (LAN, Wi-Fi Direct/Aware)**: 100 KB/s – several MB/s, *direct neighbours only* (the native
  `live` channel). Needed for anything over ~150 KB.
* **No server**: nothing is stored centrally; "for everyone" actions reach phones only when they are in range (now or later
  via store-and-forward), and an old app version can ignore them.

Legend: **Have** = already shipped · **Missing → built** = was missing, offline-feasible, implemented in this branch ·
**Partly** = feasible with an honest limit (explained) · **Not feasible offline** = needs internet/servers/bandwidth we do not have.

| # | WhatsApp feature | Status before | Verdict / what we did | Limit / note |
|---|---|---|---|---|
| 1 | Reply / quote (+ swipe-to-reply, jump to quoted) | Have | Have | — |
| 2 | Reply privately (from a group to 1:1) | Missing | **Missing → built** | Opens the 1:1 chat with the quote attached |
| 3 | Reactions (quick bar + any emoji) | Have | Have (signed `chat_ctrl/react`, one per member) | — |
| 4 | Edit message (15 min, author only) | Have | Have | Old versions keep the original text |
| 5 | Delete for me / for everyone (author only, 24 h) | Have | Have | "For everyone" reaches phones when they come in range; a phone that never comes back keeps it |
| 6 | Forward (single + multi-select, "Forwarded" label) | Have | Have | — |
| 7 | Star messages + starred filter per chat | Have | Have | — |
| 8 | Starred messages across all chats | Missing | **Missing → built** (Search screen → Starred tab) | — |
| 9 | Pin message (local) | Have (only on my phone) | Have | — |
| 10 | Pin message *for everyone* | Missing | **Missing → built** (signed `chat_ctrl/pin`; 1:1 either person, groups admins only when the group has admins) | Old versions ignore it |
| 11 | Pin chats to top of the list (max 3) | Missing | **Missing → built** | Local |
| 12 | Archive chats (+ Archived row) | Missing | **Missing → built** | Local; a new message does not un-archive (WhatsApp default "keep archived") |
| 13 | Mark as unread | Missing | **Missing → built** | Local |
| 14 | Swipe actions in the chats list | Missing | **Missing → built** (swipe → archive / pin; long-press menu too) | — |
| 15 | Mute chat / all notifications | Have | Have | SOS is never muted |
| 16 | Search inside a chat | Have | Have | — |
| 17 | Global search across all chats' messages | Missing (list search matched only titles + last preview) | **Missing → built** (Search screen: All / Starred / Media / Links / Docs) | Searches what is stored on this phone |
| 18 | Media, links & docs gallery per chat | Missing | **Missing → built** (same Search screen filtered to one chat) | — |
| 19 | Read receipts (+ privacy toggle) | Have | Have | — |
| 20 | Typing indicator | Have | Have | — |
| 21 | Online / last seen (+ privacy toggle) | Have | Have | "Last seen" = last time heard on the mesh |
| 22 | Disappearing messages (24 h / 7 d) | Have | Have | Honest limit shown: relays and old versions may keep a copy |
| 23 | View-once photo | Missing | **Missing → built** (new versioned `vo` payload inside `chat`; opened once, then the file is wiped; sender sees "Opened") | No screenshot blocking; old versions show only a "view-once photo, update to open" line and never get the picture; group view-once is readable by any group member's phone that opens it first-hand |
| 24 | Photos (compressed, HD upgrade on fast links) + camera | Have | Have | BLE photos are compressed to ≤100 KB |
| 25 | Video | Missing | **Partly → built**: clips ≤ 3 MB (~30 s low quality) over Wi-Fi/Nearby only, per-file key encrypted, chunked; receivers who were not close tap "Download when nearby" | Never over BLE (too slow) or the internet bridge; no in-app transcoder on Android, so long clips must be trimmed; playback opens the phone's video player |
| 26 | Documents / any file | Partly (only ≤48 KB vault docs) | **Missing → built**: any file from the phone picker; ≤36 KB goes inline over BLE (old versions get it too), up to 3 MB over Wi-Fi/Nearby like video | 2 GB WhatsApp limit is impossible offline |
| 27 | Voice notes (waveform, 1×/1.5×/2× speed, captions) | Have | Have | Pseudo-waveform (no audio analysis) |
| 28 | Location share | Have | Have | "Open map" needs a maps app / internet tiles |
| 29 | Live location (15 min / 1 h / 8 h, stop sharing) | Missing (only Family live) | **Missing → built** (start message carries a normal location so old versions still see a pin; signed `chat_ctrl/live` updates every 60 s; stop) | Updates only while RoamMesh is running; Kid mode: only to parent-approved people |
| 30 | Contact share | Have | Have | — |
| 31 | Polls (single / multiple answers, live results) | Missing | **Missing → built** (poll in `chat` + signed `chat_ctrl/vote`, one ballot per member, changeable) | Old versions show the question and numbered options as text |
| 32 | @mentions in groups | Have | Have | — |
| 33 | Group admins, description, icon | Have | Have | — |
| 34 | Broadcast lists | Have | Have | — |
| 35 | Status / stories (24 h) | Missing | **Partly → built**: 24 h text statuses on a colour background, shared with your active group over the mesh (store-and-forward), seen-by list | Text only (photos/video stories would flood BLE); old versions never see statuses |
| 36 | Emoji picker | Have (60 emoji) | **Upgraded**: categories + recents | — |
| 37 | Stickers | Missing | **Missing → built**: built-in emoji-art sticker pack (bundled, works offline) | No sticker store / custom stickers (would need downloads); old versions show the emoji |
| 38 | GIF search | Missing | **Not feasible offline** | Needs a GIF search service on the internet |
| 39 | Chat wallpaper (per chat) | Missing | **Missing → built** (8 Platinum presets, Daylight/Dark aware) | Local only |
| 40 | Export chat (.txt) | Missing | **Missing → built** (share sheet: Nearby Share, Bluetooth, Files, e-mail) | Media is listed, not attached |
| 41 | Chat backup / restore | Partly (encrypted identity + groups backup) | Partly | Message history is kept on the phone; full history backup needs a cloud or a big file — use Export chat |
| 42 | Block / report a person from the chat | Partly (Nearby only) | **Missing → built** for 1:1 chats in groups: block hides their messages + notifications on this phone; report is saved on the phone and sent only when you choose | They can still relay for others (mesh needs every phone) |
| 43 | Unread badges | Have | Have | — |
| 44 | Link previews | Have (offline host card) | Have | No page title/image (needs internet) |
| 45 | Drafts kept per chat | Missing | **Missing → built** (shown as "Draft:" in the list) | Local |
| 46 | Voice calls | Have (near-live 1:1, fast links only) | Have | ~1 s delay; not over BLE |
| 47 | Video calls / group calls | Missing | **Not feasible offline** | Needs sustained ~300 kbit/s+ low-latency links; mesh cannot carry it reliably |
| 48 | Multi-device / web | Missing | **Not feasible offline** | Needs a server-linked account |
| 49 | Message info (delivered/read per member) | Have | Have | — |
| 50 | Communities / channels | Missing | Not built (out of scope) | Public Nearby room + groups cover the offline case |

## Wire-compatibility rules used for every new kind
1. **New content rides the existing `chat` channel** with a smaz-compressed human fallback text (`📊 Poll: …`, `🎬 Video …`,
   `🔥 View-once photo …`, sticker emoji, `📍 Live location …`). Every older RoamMesh, the Hajj & Umrah app (same wire) and any
   future SmartPath mesh app shows that text and never crashes; unknown JSON fields are ignored by `parseChatMeta`.
2. **New controls ride `chat_ctrl`** with new `k` values (`vote`, `pin`, `live`, `vo_open`, `mreq`, `status`). Old parsers
   return `null` for unknown `k` and drop them (no crash). Every new payload carries `rv: 2` (rich version).
3. **Authority** = the verified frame sender (`from`, group-signed envelope; E2E-sealed for 1:1). Vote: one ballot per voter.
   Live update / view-once open / media re-send: only the original author (or the recipient for `vo_open`). Pin: 1:1 either person,
   group admins when the group has admins. Edits/deletes/reactions keep the existing author checks.
4. **Big media never floods BLE**: video/doc chunks go only on the native fast `live` channel (direct neighbours, never relayed,
   never on the internet bridge), encrypted with a fresh per-file ChaCha20-Poly1305 key that travels inside the (group- or
   E2E-encrypted) announce message. Caps: 3 MB per file, 10 000-char chunks, 420 chunks max, 2-minute assemble TTL.
5. **Linked networks (BitChat / Nostr)** never receive private group chat, so nothing new leaks there; their users stay view-only.
6. Crypto primitives and mesh routing are unchanged (the per-file key uses the same `@noble/ciphers` ChaCha20-Poly1305 already used by 1:1 chats).
