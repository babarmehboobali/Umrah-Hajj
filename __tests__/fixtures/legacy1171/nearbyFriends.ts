/* eslint-disable */
// FROZEN COPY of Hajj & Umrah Offline Chat 11.7.1 (19d9aac) — used only to test that 11.8.0 still talks to 11.7.1 phones. Do not edit.
/**
 * 1.1.2 (t469u): "Add" anyone in People nearby, accept/decline, then chat 1:1 privately — no shared group needed.
 * Transport: the public Nearby frame. Trust: the signed friend packet (Ed25519 profile QR) + X25519 sealed DMs.
 *
 * 11.7.1 (= RoamMesh 1.2.1, t509u/t510u) fix — "added as friend but can't chat until he is in a group":
 *  - friend messages, acks and receipts no longer depend on the public Nearby ROOM switch (that switch only controls
 *    the public room and being listed in People nearby). Friend traffic is still sealed end-to-end; nothing is ever
 *    sent in plaintext;
 *  - messages are store-and-forward: kept in an on-disk outbox and re-sent with back-off until the friend's phone
 *    returns a sealed delivery receipt (before, one radio broadcast was sent once and silently lost if the link
 *    blinked);
 *  - the friend ack is re-sent until the requester confirms it, and still matches after either phone restarted (the
 *    anonymous Nearby ids rotate on every app start; request bookkeeping is now on disk and the ack echoes `rid`).
 */
import * as Crypto from 'expo-crypto';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { directKeys } from '@/engines/DirectKeys';
import { buildSignedFriendWirePacket, parseAndVerifyFriendWirePacket } from '@/engines/FriendMeshProtocol';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore, type FriendContact } from '@/store/useFriendsStore';
import { nearbyAllowed } from '@/features/nearby/usePeopleNearbyStore';
import {
  ACK_RECEIPT_PREFIX,
  cleanFriendName,
  dueOutboxItems,
  expiredOutboxIds,
  FRIEND_DM_MAX_TEXT,
  FriendRequestReceiveGuard,
  FriendRequestSendGuard,
  makeFriendBody,
  nearbyTarget,
  DM_MAX_AGE_MS,
  outboxRetryDelay,
  parseFriendBody,
  parseFriendDmBody,
  parseFriendReceiptBody,
  type FriendDmBody,
  type FriendReceiptBody,
} from './nearbyFriendsPolicy';
import { FRIEND_REQUEST_KEEP_MS, useFriendChatStore } from './useFriendChatStore';

const sendGuard = new FriendRequestSendGuard();
const receiveGuard = new FriendRequestReceiveGuard();
/** An outgoing request stays answerable for 7 days (same as the Friends list). */
const REQUEST_ANSWER_MS = FRIEND_REQUEST_KEEP_MS;
/** An accepted ack is repeated every 20 s for 10 minutes, until the requester confirms it. */
const ACK_RETRY_MS = 20_000;
const ACK_RETRY_FOR_MS = 10 * 60_000;
/** At most one receipt per message id every 3 s (a duplicate DM still gets one: the first receipt may have been lost). */
const RECEIPT_MIN_GAP_MS = 3_000;
const receiptSentAt = new Map<string, number>();

/** "Show me to people nearby" switch: being listed and receiving requests from anonymous people nearby. */
function roomAllowed(): boolean {
  return nearbyAllowed();
}

/**
 * Private FRIEND chat gate: always on (Hajj & Umrah has no Kid mode). NOT tied to "Show me to people nearby": before
 * 11.7.1 a friend who hid from People nearby could neither send nor receive anything.
 */
export function friendChatAllowed(): boolean {
  return true;
}

async function myQr(): Promise<string | null> {
  await profileIdentity.ensure();
  await directKeys.ensure();
  return profileIdentity.buildMyProfileQr(useAppStore.getState().profile, directKeys.publicKey());
}

function myUserId(): string {
  return useAppStore.getState().profile.userId || profileIdentity.userId() || '';
}

function findFriend(userId: string, memberId?: number): FriendContact | undefined {
  return useFriendsStore.getState().friends.find((f) => f.userId === userId && (memberId === undefined || f.memberId === memberId));
}

/** Adds the local "Friend added" line once, so the new friend shows up in Chats straight away. */
export function seedFriendChat(userId: string, now: number = Date.now()): void {
  const st = useFriendChatStore.getState();
  if ((st.chats[userId] ?? []).some((m) => m.sys === 'added')) return;
  st.add(userId, { id: `sys_added_${userId}`, mine: false, text: '', ts: now, sys: 'added' });
  st.markRead(userId, now);
}

export type NearbyRequestResult = { ok: true; links: number } | { ok: false; reason: 'not_allowed' | 'rate' | 'radio' | 'identity' };

function newRequestId(): string {
  return Crypto.randomUUID().replace(/-/g, '').toLowerCase();
}

/** Sends a signed friend request to one anonymous nearby phone (by its rotating Nearby id). */
export async function sendNearbyFriendRequest(nearbyId: number): Promise<NearbyRequestResult> {
  if (!roomAllowed()) return { ok: false, reason: 'not_allowed' };
  const now = Date.now();
  if (!sendGuard.accept(String(nearbyId), now)) return { ok: false, reason: 'rate' };
  const qr = await myQr();
  if (!qr) return { ok: false, reason: 'identity' };
  const pkt = buildSignedFriendWirePacket('friend_req', nearbyTarget(nearbyId), qr, now);
  if (!pkt) return { ok: false, reason: 'identity' };
  // Bookkeeping BEFORE the radio send: a fast ack can arrive while sendPublic is still awaiting (race, ChatGPT P0).
  const q = newRequestId();
  const st = useFriendChatStore.getState();
  const myNid = p2pMeshController.getNearbySenderId(now);
  st.notePendingReq(q, { nid: nearbyId, myNid, at: now, expiresAt: now + REQUEST_ANSWER_MS });
  st.noteRequested(nearbyId, now, myNid);
  const res = await p2pMeshController.sendPublic(makeFriendBody('req', nearbyId, pkt, now, undefined, q));
  if (!res) {
    useFriendChatStore.getState().dropPendingReq(q);
    return { ok: false, reason: 'radio' };
  }
  if (res.senderId !== myNid) useFriendChatStore.getState().noteRequested(nearbyId, now, res.senderId);
  return { ok: true, links: res.links };
}

async function transmitAck(userId: string, ack: { nid: number; rid?: number; q?: string }): Promise<boolean> {
  const qr = await myQr();
  if (!qr) return false;
  const now = Date.now();
  const pkt = buildSignedFriendWirePacket('friend_ack', userId, qr, now);
  if (!pkt) return false;
  const res = await p2pMeshController.sendPublic(makeFriendBody('ack', ack.nid, pkt, now, ack.rid, ack.q));
  return Boolean(res && res.links > 0);
}

/**
 * After "Accept" (Friends or Requests screen): seeds the chat and, if the request came over Nearby, answers it the same
 * way — repeated until the requester confirms (they may be out of range for a moment, or restart the app).
 */
export async function sendNearbyFriendAck(userId: string): Promise<boolean> {
  if (findFriend(userId)) seedFriendChat(userId);
  const st = useFriendChatStore.getState();
  const nearbyId = st.requesterNearbyId[userId];
  if (!nearbyId || !friendChatAllowed()) return false;
  const now = Date.now();
  const q = st.requesterQ[userId];
  const ack = { nid: nearbyId, rid: st.requesterRid[userId], ...(q ? { q } : {}), until: now + ACK_RETRY_FOR_MS, nextAt: now + ACK_RETRY_MS };
  st.setPendingAck(userId, ack);
  return transmitAck(userId, ack);
}

export type FriendDmResult =
  | { ok: true; links: number; queued: boolean }
  | { ok: false; reason: 'not_friend' | 'no_key' | 'empty' | 'radio' | 'not_allowed' | 'queue_full' };

async function transmitDm(body: FriendDmBody): Promise<number> {
  const res = await p2pMeshController.sendPublic(body);
  return res ? res.links : 0;
}

/**
 * Private 1:1 message to a friend over Nearby radio, sealed end-to-end with the X25519 direct key. Always kept in the
 * outbox until the friend confirms it, so a message typed while nobody is in range is delivered when they come back.
 */
export async function sendFriendDm(userId: string, text: string): Promise<FriendDmResult> {
  if (!friendChatAllowed()) return { ok: false, reason: 'not_allowed' };
  const clean = text.trim().slice(0, FRIEND_DM_MAX_TEXT);
  if (!clean) return { ok: false, reason: 'empty' };
  const friend = findFriend(userId);
  if (!friend) return { ok: false, reason: 'not_friend' };
  await directKeys.ensure();
  const me = useAppStore.getState().profile;
  const sealed = directKeys.seal(clean, me.memberId, friend.memberId, friend.x25519PublicKey);
  if (!sealed) return { ok: false, reason: 'no_key' };
  const now = Date.now();
  const id = Crypto.randomUUID();
  const body: FriendDmBody = { pub: 1, fdm: 1, to: friend.userId, from: myUserId(), fm: me.memberId, id, ts: now, s: sealed };
  // 1.2.1 (t511u/t512u): our current profile name rides along, sealed, so the friend never sees a stale/guest name.
  const myName = cleanFriendName(me.displayName);
  if (myName) {
    const ns = directKeys.seal(myName, me.memberId, friend.memberId, friend.x25519PublicKey);
    if (ns) body.ns = ns;
  }
  const st = useFriendChatStore.getState();
  // Queue first: a message that does not fit is refused (the user sees it), never silently dropped later.
  if (!st.queue({ id, userId: friend.userId, body, firstAt: now, tries: 1, nextAt: now + outboxRetryDelay(1) })) {
    return { ok: false, reason: 'queue_full' };
  }
  st.add(friend.userId, { id, mine: true, text: clean, ts: now, links: 0, st: 'pending' });
  const links = await transmitDm(body);
  if (links > 0) useFriendChatStore.getState().setStatus(friend.userId, id, 'sent');
  return { ok: true, links, queued: links === 0 };
}

/** Manual retry of a message that gave up (24 h without a receipt). */
export async function retryFriendDm(userId: string, id: string): Promise<boolean> {
  const msg = (useFriendChatStore.getState().chats[userId] ?? []).find((m) => m.id === id && m.mine);
  if (!msg) return false;
  const res = await sendFriendDm(userId, msg.text);
  if (res.ok) {
    const st = useFriendChatStore.getState();
    useFriendChatStore.setState({ chats: { ...st.chats, [userId]: (st.chats[userId] ?? []).filter((m) => m.id !== id) } });
  }
  return res.ok;
}

let flushing = false;
/**
 * Re-sends due outbox messages and pending acks. Called every few seconds by the Nearby service while the radio runs
 * and whenever a new radio link comes up (`force` = ignore back-off once).
 */
export async function flushFriendOutbox(now: number = Date.now(), force = false): Promise<number> {
  if (flushing || !friendChatAllowed() || !p2pMeshController.isRunning()) return 0;
  flushing = true;
  let sent = 0;
  try {
    const st = useFriendChatStore.getState();
    for (const id of expiredOutboxIds(st.outbox, now)) {
      const item = st.outbox[id]!;
      st.dequeue(id);
      st.setStatus(item.userId, id, 'failed');
    }
    const items = force
      ? Object.values(useFriendChatStore.getState().outbox).sort((a, b) => a.firstAt - b.firstAt)
      : dueOutboxItems(useFriendChatStore.getState().outbox, now);
    for (const item of items.slice(0, 20)) {
      if (!findFriend(item.userId)) {
        useFriendChatStore.getState().dequeue(item.id);
        continue;
      }
      const links = await transmitDm(item.body);
      const tries = item.tries + 1;
      useFriendChatStore.getState().updateOutbox(item.id, { tries, nextAt: now + outboxRetryDelay(tries) });
      if (links > 0) {
        sent++;
        useFriendChatStore.getState().setStatus(item.userId, item.id, 'sent');
      }
    }
    for (const [userId, ack] of Object.entries(useFriendChatStore.getState().pendingAcks)) {
      if (now > ack.until || !findFriend(userId)) {
        useFriendChatStore.getState().setPendingAck(userId, null);
        continue;
      }
      if (!force && ack.nextAt > now) continue;
      useFriendChatStore.getState().setPendingAck(userId, { ...ack, nextAt: now + ACK_RETRY_MS });
      if (await transmitAck(userId, ack)) sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}

/** Sealed receipt: proves to the friend that THIS phone (holder of our X25519 key) has the message. */
async function sendReceipt(friend: FriendContact, id: string, now: number): Promise<void> {
  const last = receiptSentAt.get(id) ?? 0;
  if (now - last < RECEIPT_MIN_GAP_MS) return;
  receiptSentAt.set(id, now);
  if (receiptSentAt.size > 500) receiptSentAt.delete(receiptSentAt.keys().next().value as string);
  await directKeys.ensure();
  const me = useAppStore.getState().profile;
  const s = directKeys.seal(id, me.memberId, friend.memberId, friend.x25519PublicKey);
  if (!s) return;
  const body: FriendReceiptBody = { pub: 1, fdr: 1, to: friend.userId, from: myUserId(), fm: me.memberId, id, s };
  await p2pMeshController.sendPublic(body);
}

function myAckTargets(now: number): (id: number) => boolean {
  const current = p2pMeshController.getNearbySenderId(now);
  const mine = useFriendChatStore.getState().myReqIds;
  return (id) => id === current || (mine[id] !== undefined && now - mine[id]! <= REQUEST_ANSWER_MS);
}

/** Public-room hook. Returns true when the body was a friend request/ack/DM/receipt (handled or dropped). */
export function handleNearbyFriendBody(raw: unknown, senderId: number, now: number = Date.now()): boolean {
  const dm = parseFriendDmBody(raw);
  if (dm) {
    if (friendChatAllowed() && handleDm(dm, now)) useFriendChatStore.getState().noteNearbyUser(senderId, dm.from);
    return true;
  }
  const rc = parseFriendReceiptBody(raw);
  if (rc) {
    if (friendChatAllowed() && handleReceipt(rc)) useFriendChatStore.getState().noteNearbyUser(senderId, rc.from);
    return true;
  }
  const fb = parseFriendBody(raw);
  if (!fb) return false;

  if (fb.fr === 'req') {
    // Requests come from People nearby: only while this phone is in the public room.
    if (!roomAllowed()) return true;
    if (fb.to !== p2pMeshController.getNearbySenderId(now)) return true;
  } else {
    if (!friendChatAllowed()) return true;
    // An ack carrying the random request id of a request we have on disk is ours whatever our Nearby id is now;
    // without it (older builds) it must be addressed to one of our recent Nearby ids.
    if (!fb.q && !myAckTargets(now)(fb.to)) return true;
  }
  const parsed = parseAndVerifyFriendWirePacket(fb.pkt);
  if (!parsed.valid || !parsed.senderClaims || !parsed.toUserId) return true;
  const claims = parsed.senderClaims;
  if (claims.userId === myUserId()) return true;
  const friends = useFriendsStore.getState();
  if (friends.isBlocked(claims.userId, claims.memberId) || friends.isSessionBlocked(claims.userId)) return true;

  if (fb.fr === 'req' && parsed.kind === 'friend_req') {
    if (parsed.toUserId !== nearbyTarget(fb.to)) return true;
    if (!receiveGuard.accept(senderId, now)) return true;
    const existing = findFriend(claims.userId);
    // No silent key replacement: a "friend" whose signing key differs from the one we saved is ignored.
    if (existing && existing.ed25519PublicKeyHex && existing.ed25519PublicKeyHex !== claims.ed25519Pk) return true;
    useFriendChatStore.getState().noteRequester(claims.userId, senderId, fb.to, now, fb.q);
    useFriendChatStore.getState().noteNearbyUser(senderId, claims.userId);
    if (existing) {
      // Already friends (e.g. they reinstalled): answer straight away, and take their current signed name.
      friends.updateFriendName(claims.userId, claims.name);
      void sendNearbyFriendAck(claims.userId);
      return true;
    }
    friends.receiveIncomingRequest(claims);
    return true;
  }
  if (fb.fr === 'ack' && parsed.kind === 'friend_ack') {
    if (parsed.toUserId !== myUserId()) return true;
    // Only an answer to a request WE sent to that anonymous phone (no unsolicited "friend injection"). The ack names
    // the id we addressed (`rid`); older builds don't send it, then the frame's sender id must match.
    const chat = useFriendChatStore.getState();
    if (fb.q) {
      // 1.2.1+: the ack must echo the random id of a request we sent (persisted; survives id rotation and restarts).
      const pending = chat.pendingReqs[fb.q];
      if (!pending || now > pending.expiresAt) return true;
    } else {
      // Ack from a 1.2.0 phone (no request id): it must come from the very Nearby id we asked.
      const askedAt = chat.requested[senderId];
      if (!askedAt || now - askedAt > REQUEST_ANSWER_MS) return true;
    }
    const known = findFriend(claims.userId);
    if (known && known.ed25519PublicKeyHex && known.ed25519PublicKeyHex !== claims.ed25519Pk) return true;
    if (fb.q) chat.dropPendingReq(fb.q);
    if (!known) {
      friends.receiveIncomingRequest(claims);
      friends.acceptRequest(claims.userId);
    } else {
      useFriendsStore.getState().updateFriendName(claims.userId, claims.name);
    }
    useFriendChatStore.getState().noteNearbyUser(senderId, claims.userId);
    const friend = findFriend(claims.userId);
    if (friend) {
      seedFriendChat(friend.userId, now);
      // Tell them we have it, so they stop repeating the ack.
      void sendReceipt(friend, `${ACK_RECEIPT_PREFIX}${fb.ts}`, now);
      void flushFriendOutbox(now, true);
    }
    return true;
  }
  return true;
}

/** Returns true when the receipt was genuine (sealed by that friend). */
function handleReceipt(rc: FriendReceiptBody): boolean {
  if (rc.to !== myUserId()) return false;
  const friend = findFriend(rc.from, rc.fm);
  if (!friend || useFriendsStore.getState().isBlocked(friend.userId, friend.memberId)) return false;
  const me = useAppStore.getState().profile;
  const opened = directKeys.open(rc.s, me.memberId, friend.memberId, friend.x25519PublicKey);
  if (opened === null || opened !== rc.id) return false;
  const st = useFriendChatStore.getState();
  if (rc.id.startsWith(ACK_RECEIPT_PREFIX)) {
    st.setPendingAck(friend.userId, null);
    return true;
  }
  const item = st.outbox[rc.id];
  if (item && item.userId !== friend.userId) return false;
  st.dequeue(rc.id);
  st.setStatus(friend.userId, rc.id, 'delivered');
  return true;
}

/** Returns true when the DM was genuine (opened with that friend's key). */
function handleDm(dm: FriendDmBody, now: number): boolean {
  if (dm.to !== myUserId()) return false;
  const friends = useFriendsStore.getState();
  const friend = friends.friends.find((f) => f.userId === dm.from && f.memberId === dm.fm);
  if (!friend || friends.isBlocked(friend.userId, friend.memberId)) return false;
  if (dm.ts - now > 10 * 60_000 || now - dm.ts > DM_MAX_AGE_MS) return false;
  const me = useAppStore.getState().profile;
  const text = directKeys.open(dm.s, me.memberId, friend.memberId, friend.x25519PublicKey);
  if (text === null) return false;
  if (dm.ns) {
    const name = cleanFriendName(directKeys.open(dm.ns, me.memberId, friend.memberId, friend.x25519PublicKey));
    if (name) friends.updateFriendName(friend.userId, name);
  }
  const st = useFriendChatStore.getState();
  if (!st.markSeen(dm.id, now)) {
    // Already stored (a re-send because our receipt was lost): just confirm again.
    void sendReceipt(friend, dm.id, now);
    return true;
  }
  // A message from them proves they have us as a friend: stop repeating our ack.
  if (st.pendingAcks[friend.userId]) st.setPendingAck(friend.userId, null);
  st.add(friend.userId, { id: dm.id, mine: false, text: text.slice(0, FRIEND_DM_MAX_TEXT), ts: Math.min(dm.ts, now), rxAt: now });
  void sendReceipt(friend, dm.id, now);
  return true;
}
