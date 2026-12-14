import {tinyPhoto} from './transferPreview';
import {jpegFileName} from './directAttachmentMedia';
import { RangeRoutes, type Carrier, packRange, unpackRange } from './privateRange';
import { LocalMediaSessions } from './localMediaSessions';
import { DirectMediaIngressGuard } from './nearbyPolicy';
import { markArrival } from './receivedRoute';
import { nativeAttachmentsEnabled } from '@/features/nearby/nativeAttachmentGate';
import { canAcknowledgeRead, applyPrivateReads } from './friendRead';
import { friendCallChannel, type FriendCallInvite } from '@/features/call/friendCallChannel';
import { captureOperationOrigin, operationOriginCurrent } from '@/engines/FriendCallOrigin';
import { privateTransmissionBlocked } from '@/engines/PrivateTransmissionAuthority';
import { LIVE_TRANSPORTS } from '@/mesh/LivePtt';
import { validCallHearing } from '@/mesh/CallProtocol';
import { deriveUserIdFromPublicKeyHex } from '@/engines/ProfileIdentity';
import { AppState } from 'react-native';
import { notificationEngine } from '@/engines/NotificationEngine';
import { consentMeshNearbyAuth } from '@/features/consentMesh/flags';
import { applyProfileReceipt, pendingProfileSnapshot, receiveProfileSnapshot } from '@/features/profile/privateProfile';
import { cachedPrivateProfile, privateProfileWritePending, transactPrivateProfile } from '@/features/profile/privateProfileStore';
import { openProfileBody, sealableProfileBody, type PrivateProfilePacket } from '@/features/profile/privateProfileWire';
import { attachmentQaSession, communicationQa, communicationQaEnabled, p05RetryDueQa } from './communicationQa';
import { FriendContinuations, type FriendContinuationClaim } from './friendContinuations';
import { duePrivateAcceptance, earliestPrivateAcceptanceWake, nextPrivateAcceptance, PrivateAcceptanceBudget } from './privateAcceptanceSchedule';
import type { DirectMedia } from './directAttachmentMedia';
import type { ControlReservation } from './friendControlIngress';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import { attachmentRecallId, type AttachmentView, DirectAttachments, isAttachmentOffer, type AttachmentOwner, type Context as AttachmentContext, type Control as AttachmentControl } from './directAttachments';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { bulkAllowed } from '@/features/hypermesh/continuity';
import { secureGetEncryptedItem, secureSetEncryptedItem, secureRemoveItem, secureStorageStatus } from '@/store/secureKv';
import * as rendezvous from './friendRendezvous';
import { isPublicKey } from '@/mesh/DirectCrypto';
import { announcesPresence } from '@/features/privacy/visibility';
import * as proof from './friendRequestProof';
import { secureGetItem } from '@/store/secureKv';
import { preferFriendCarry } from '@/mesh/FriendCarry';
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
import { FriendDirectLinks, type DirectProof, type DirectRoute } from './friendDirectLinks';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { FRIEND_BRIDGE_MAX_TAGS, FRIEND_NEARBY_WINDOW_MS, bridgeRouteWanted, friendTagsFor, tagSetSignature } from '@/mesh/FriendBridge';
import { utcDayIndex } from '@/mesh/InternetBridge';
import { useLivePresenceStore } from './useLivePresenceStore';
import { parseGroupInviteText, joinGroupFromFriend } from '@/engines/FriendGroupInvite';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { directKeys } from '@/engines/DirectKeys';
import { buildSignedFriendWirePacket, dispatchFriendPacketOverMesh, parseAndVerifyFriendWirePacket } from '@/engines/FriendMeshProtocol';
import { useAppStore } from '@/store/useAppStore';
import { isFriendVerified, useFriendsStore, type FriendContact } from '@/store/useFriendsStore';
import { nearbyAllowed, usePeopleNearbyStore } from './usePeopleNearbyStore';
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
  OUTBOX_GIVE_UP_MS,
  type FriendOutboxItem,
  outboxRetryDelay,
  parseFriendBody,
  parseFriendDmBody,
  parseFriendReceiptBody,
  type FriendDmBody,
  type FriendReceiptBody,
} from './nearbyFriendsPolicy';
import { FRIEND_REQUEST_KEEP_MS, hasDurableFriendDelivery, hasDurableSentReceipt, useFriendChatStore, type PendingReceipt } from './useFriendChatStore';
import { friendReceiveScope, type ReceiveDelivery } from './friendReceiveJournal';
import type { DmSealed } from '@/mesh/DirectCrypto';
import type { PartyIdentity } from '@/crypto/friendRatchet';
import {
  dropSession,
  ensureFriendSessions,
  ensureFriendSessionCheckpoint,
  flushFriendSessions,
  finishFriendReceive,
  friendSessionsLoaded,
  hasSession,
  isInitiator,
  myCapAdvert,
  notePeerCap,
  notePeerLegacy,
  openV3,
  parseCapAdvert,
  parseFdm3Payload,
  peerCap,
  sealV3,
  FDM_CAP,
  type Fdm3Payload,
} from './friendSessions';
import { FRIEND_REPLY_SNIPPET, type FriendChatMessage } from './nearbyFriendsPolicy';

const sendGuard = new FriendRequestSendGuard();
const receiveGuard = new FriendRequestReceiveGuard();
/** An outgoing request stays answerable for 7 days (same as the Friends list). */
const REQUEST_ANSWER_MS = FRIEND_REQUEST_KEEP_MS;
/**
 * An accepted ack is repeated until the requester confirms it (or the request itself expires, 7 days). Before 1.4.0 /
 * 11.9.0 it was repeated every 20 s for only 10 minutes, so a requester who was out of radio range, or whose app was
 * closed, for longer than that never saw "accepted". Now: every 20 s for the first 10 minutes, then every 2 minutes up
 * to 1 hour, then every 10 minutes; always again straight away when a radio link comes up.
 */
const ACK_RETRY_MS = 20_000;
const ACK_RETRY_FOR_MS = REQUEST_ANSWER_MS;
/** The group-mesh route (QR / same-group friends) is tried at most this many times per accept. */
const ACK_MESH_MAX_TRIES = 6;
export function ackRetryDelay(tries: number): number {
  return tries < 30 ? ACK_RETRY_MS : tries < 60 ? 120_000 : 600_000;
}
/** At most one receipt per message id every 3 s (a duplicate DM still gets one: the first receipt may have been lost). */
const RECEIPT_MIN_GAP_MS = 3_000;
/**
 * Gate M1: when each receipt was last HANDED TO A TRANSPORT (radio links > 0, courier or bridge). Only a successful
 * submission sets it: an early return (scope, identity, seal, sender id), a send that reached no link and a rejected or
 * throwing transmission leave it unchanged. Gate M2: the same time is kept on the receipt's persisted row (`sentAt`, in
 * the encrypted friend chat store), so the 3 s gap also holds across a restart.
 */
const receiptSentAt = new Map<string, number>();
/** Gate M1: direct answers in progress. A duplicate that arrives meanwhile waits for the outcome instead of stacking up. */
const receiptSubmitting = new Map<string, { again: boolean }>();
/** A receipt is repeated (persisted) for 24 h: 20 s, 1 min, 3 min, 10 min, 30 min, 1 h, 2 h, 4 h, 8 h, 12 h; also on every link-up. */
const RECEIPT_KEEP_MS = 24 * 3600_000;
const RECEIPT_DELAYS_MS = [20_000, 60_000, 180_000, 600_000, 1_800_000, 3_600_000, 7_200_000, 14_400_000, 28_800_000, 43_200_000];
export function receiptRetryDelay(tries: number): number {
  return RECEIPT_DELAYS_MS[Math.min(Math.max(0, tries), RECEIPT_DELAYS_MS.length - 1)]!;
}
/** After a link-up flush, a pending receipt is not re-sent more often than this. */
const RECEIPT_FORCE_GAP_MS = 15_000;
// Link wakes can make an entire durable backlog eligible. Spread background replays
// across existing service ticks, leaving immediate authenticated reply work independent.
const RECEIPT_REPLAY_PACE_MS = 6_000;
let receiptReplayAt = -Infinity;

/* ---------------- 1.3.0 / 11.8.0: identities, legacy (dual-open) sealing and fdm v3 ---------------- */

function myParty(): PartyIdentity | null {
  const userId = myUserId();
  const ed = profileIdentity.publicKeyHex() || useAppStore.getState().profile.ed25519PublicKeyHex;
  const x = directKeys.publicKey();
  return userId && ed && x ? { userId, ed25519Hex: ed, x25519B64: x } : null;
}
function friendParty(f: FriendContact): PartyIdentity | null {
  return f.userId && f.ed25519PublicKeyHex && f.x25519PublicKey ? { userId: f.userId, ed25519Hex: f.ed25519PublicKeyHex, x25519B64: f.x25519PublicKey } : null;
}
function legacySeal(text: string, friend: FriendContact): DmSealed | null {
  const me = useAppStore.getState().profile;
  return directKeys.seal(text, me.memberId, friend.memberId, friend.x25519PublicKey);
}
/**
 * memberId KDF fix (dual-open): the legacy key mixes in both memberIds, which change when a phone is restored from
 * backup. Try the ids the SENDER says it used (fm = theirs, tm = ours) before the stored ones; returns which of their
 * ids worked so the stored one can be corrected. Authenticated: only the friend's X25519 key can produce it.
 */
function legacyOpen(sealed: DmSealed | undefined, friend: FriendContact, fm?: number, tm?: number): { text: string; theirId: number } | null {
  if (!sealed) return null;
  const me = useAppStore.getState().profile;
  const mine = [...new Set([tm, me.memberId].filter((v): v is number => typeof v === 'number'))];
  const theirs = [...new Set([fm, friend.memberId].filter((v): v is number => typeof v === 'number'))];
  for (const m of mine) {
    for (const t of theirs) {
      const text = directKeys.open(sealed, m, t, friend.x25519PublicKey);
      if (text !== null) return { text, theirId: t };
    }
  }
  return null;
}
function capField(friend: FriendContact): DmSealed | undefined {
  const adv = myCapAdvert();
  return adv ? (legacySeal(JSON.stringify(adv), friend) ?? undefined) : undefined;
}
/**
 * A signed request / accept from an existing friend carries their current x25519 key and member id (bound to their signing
 * key). Take them, so a friend whose key or member id changed is not stuck with receipts / messages we can no longer open.
 */
function refreshFromSignedClaims(claims: { userId: string; ed25519Pk: string; x25519Pk?: string; memberId: number }): void {
  const r = useFriendsStore.getState().refreshFriendFromClaims(claims);
  if (!r.changed) return;
  if (r.keyChanged) {
    dropSession(claims.userId);
    const f = findFriend(claims.userId);
    if (f) resealOutboxFor(f, Date.now());
  }
}
function correctMemberId(friend: FriendContact, theirId: number): void {
  if (theirId === friend.memberId) return;
  useFriendsStore.setState((s) => ({ friends: s.friends.map((f) => (f.userId === friend.userId ? { ...f, memberId: theirId } : f)) }));
}

/** True when chat extras (reply/react/edit/delete, forward secrecy) can be used with this friend right now. */
export function friendSupportsV3(userId: string): boolean {
  const cap = peerCap(userId);
  if (!cap || cap.cap < FDM_CAP) return false;
  return hasSession(userId) || isInitiator(myUserId(), userId);
}

/**
 * Builds a DM body: v3 (forward-secret) when the friend runs 1.3.0 / 11.8.0+, else the legacy sealed text every
 * version can open. Control payloads (react/edit/delete/hello) are v3 only (null when not possible).
 */
function buildDmBody(friend: FriendContact, id: string, now: number, payload: Fdm3Payload, legacyText: string | null): FriendDmBody | null {
  const me = useAppStore.getState().profile;
  const from = myUserId();
  if (!from) return null; // Stage 1 H3: a body with `from: ''` is parsed by no phone
  const base: FriendDmBody = { pub: 1, fdm: 1, to: friend.userId, from, fm: me.memberId, id, ts: now, tm: friend.memberId };
  const cs = capField(friend);
  if (cs) base.cs = cs;
  const mine = myParty();
  const peer = friendParty(friend);
  const env = mine && peer ? sealV3(mine, directKeys.identityPrivate(), peer, JSON.stringify(payload), now) : null;
  if (env) return { ...base, r: env };
  if (legacyText === null) return null;
  const sealed = legacySeal(legacyText, friend);
  if (!sealed) return null;
  const body: FriendDmBody = { ...base, s: sealed };
  const myName = cleanFriendName(me.displayName);
  if (myName) {
    const ns = legacySeal(myName, friend);
    if (ns) body.ns = ns;
  }
  return body;
}

function payloadText(p: Fdm3Payload): string | null {
  return p.k === 'm' ? p.t : null;
}

/** Re-seals a friend's queued messages (after a session reset or when they turned out to run an old build). */
function resealOutboxFor(friend: FriendContact, now: number): void {
  const st = useFriendChatStore.getState();
  for (const item of Object.values(st.outbox)) {
    if (item.userId !== friend.userId || !item.body.r) continue;
    const p = item.pl ? parseFdm3Payload(item.pl) : null;
    const body = p ? buildDmBody(friend, item.id, item.body.ts, p, payloadText(p)) : null;
    if (!body) {
      useFriendChatStore.getState().dequeue(item.id);
      if (p?.k === 'm') useFriendChatStore.getState().setStatus(friend.userId, item.id, 'failed');
      continue;
    }
    useFriendChatStore.getState().updateOutbox(item.id, { body, nextAt: now });
  }
}

/** Queues and transmits a v3 control/hello payload (never shown as a chat line). */
async function sendHiddenPayload(friend: FriendContact, payload: Fdm3Payload): Promise<boolean> {
  const now = Date.now();
  const id = Crypto.randomUUID();
  const body = buildDmBody(friend, id, now, payload, null);
  if (!body) return false;
  const pl = JSON.stringify(payload);
  if (!useFriendChatStore.getState().queue({ id, userId: friend.userId, body, firstAt: now, tries: 1, nextAt: now + outboxRetryDelay(1), pl, hidden: true })) return false;
  await transmitDm(body, 0);
  return true;
}

function handleCapAdvert(friend: FriendContact, cs: DmSealed | undefined, fm: number | undefined, tm: number | undefined, isV3: boolean, now: number): void {
  if (cs) {
    const adv = parseCapAdvert(legacyOpen(cs, friend, fm, tm)?.text ?? null);
    if (!adv) return;
    const firstTime = !peerCap(friend.userId);
    notePeerCap(friend.userId, adv, now);
    // We start the session: send a hidden hello so they can use forward secrecy straight away.
    if (firstTime && !hasSession(friend.userId) && isInitiator(myUserId(), friend.userId)) void sendHiddenPayload(friend, { k: 'hello' });
    return;
  }
  // A genuine sealed legacy frame without an advert: an old build (maybe they reinstalled an older APK).
  if (!isV3 && notePeerLegacy(friend.userId)) resealOutboxFor(friend, now);
}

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
  try {
    await profileIdentity.ensure();
  } catch {
    return null; // B3.4 task A: identity unavailable (fails closed): nothing signed is sent; retried later
  }
  await directKeys.ensure();
  return profileIdentity.buildMyProfileQr(useAppStore.getState().profile, directKeys.publicKey());
}

export function myUserId(): string {
  // The id inside our signed QR is derived from our signing key; prefer it so a stale stored profile.userId can never make us
  // reject an ack / DM that is addressed to the id our friends actually know.
  const signed = profileIdentity.userId();
  if (signed) return signed;
  // P0-A / A4 (review B3): while the identity needs the user's recovery decision, the stored id belongs to a lost or
  // replaced key: it is not ours to answer for or to send as.
  if (profileIdentity.recoveryState()) return '';
  return useAppStore.getState().profile.userId || '';
}
/**
 * A4 (review B3): the id of the loaded signing key; the stored profile id only as the 1.3.0 interop alias of that same
 * key (never while the identity needs recovery, never when the stored profile records a different signing key).
 */
export function isMyUserId(id: string | undefined): boolean {
  if (!id) return false;
  if (id === myUserId()) return true;
  const signedKey = profileIdentity.publicKeyHex();
  if (!signedKey || profileIdentity.recoveryState()) return false;
  const stored = useAppStore.getState().profile;
  const storedKey = (stored.ed25519PublicKeyHex ?? '').trim().toLowerCase();
  return id === stored.userId && (storedKey === '' || storedKey === signedKey.toLowerCase());
}

/**
 * Stage 1 H3 (port of RoamMesh 5.1 ensureFriendKeys): everything a friend frame needs — the X25519 key, the
 * forward-secret sessions AND the signing identity (our stable userId). After a process restart nothing loaded the
 * identity until the Friends or profile screen asked for it, and profile.userId is empty on a phone whose profile
 * editor was never opened. myUserId() was then '': every DM addressed to us was dropped without a receipt, and our
 * own DMs and receipts left with `from: ''`, which no phone parses. Friend chat stopped in both directions.
 */
async function ensureFriendKeys(): Promise<void> {
  await directKeys.ensure();
  await ensureFriendSessions();
  try {
    await profileIdentity.ensure();
  } catch {
    /* myUserId() falls back to the stored profile */
  }
  // The stored id was never written on this phone (only the profile editor does): fill it with the signed one.
  const uid = profileIdentity.userId();
  if (uid && !useAppStore.getState().profile.userId) useAppStore.getState().updateProfile({ userId: uid });
}
function friendKeysReady(): boolean {
  return friendSessionsLoaded() && Boolean(profileIdentity.userId()) && directKeys.publicKey() !== null;
}

/** Friend by userId, else by the member id the frame claims (the frame is authenticated afterwards by opening it with that friend's key). */
function findFriendFor(userId: string, claimedMemberId?: number): FriendContact | undefined {
  const byId = findFriend(userId);
  if (byId || typeof claimedMemberId !== 'number') return byId;
  const same = useFriendsStore.getState().friends.filter((f) => f.memberId === claimedMemberId);
  return same.length === 1 ? same[0] : undefined;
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

export type NearbyRequestResult = { ok: true; links: number; confirmed?: true } | { ok: false; reason: 'not_allowed' | 'rate' | 'radio' | 'identity' | 'queued' };

function newRequestId(): string {
  return Crypto.randomUUID().replace(/-/g, '').toLowerCase();
}

// Only in-flight sends consult this small cache. The durable friend row is the source of truth after acceptance.
const recentlyAcceptedRequest = new Map<string, number>();
function acceptanceArrived(q: string): boolean {
  const at = recentlyAcceptedRequest.get(q);
  return at !== undefined && Math.abs(Date.now() - at) < 60000;
}

/** Read behind the encrypted store's ordered write queue. A failed write cannot acknowledge a request. */
async function persistedAttempt(q: string, attempts: number): Promise<boolean> {
  try {
    if (secureStorageStatus().mode !== 'encrypted') return false;
    const raw = await secureGetItem(useFriendChatStore.persist.getOptions().name!);
    return raw !== null && JSON.parse(raw).state.pendingReqs[q]?.retry?.attempts === attempts;
  } catch { return false; }
}

const friendContinuations = new FriendContinuations();
// Return paths are only delivery hints. They cannot add a friend or make a sender stop retrying.
const DIRECT_ACCEPTANCE_BURST = 4;
const acceptanceReturnPaths = new Map<string, {q: string; key: string; token: string; binding: string; until: number; directBurst: number; submitted: boolean; receiptSignature: string}>();

export function clearFriendContinuations(): void {
  friendContinuations.clear();
  acceptanceReturnPaths.clear();
}

export function friendContinuationAdmission(token: string | undefined, now: number, claim?: FriendContinuationClaim) {
  if (!rendezvous.enabled || !canInitiatePrivateRequest() || !friendChatAllowed() ||
      !useFriendsStore.persist.hasHydrated() || !useFriendChatStore.persist.hasHydrated()) return {reserved:0};
  const pending = useFriendChatStore.getState().pendingReqs;
  return friendContinuations.lookup(token,now,row => {
    const request = pending[row.requestId];
    const friend = request?.acceptedUser ? findFriend(request.acceptedUser) : undefined;
    return !!request && p2pMeshController.hasLiveNearbyToken(row.token) && request.expiresAt >= now &&
      request.retry?.owner === myUserId() && request.retry?.proof.privateBox === true &&
      request.retry.proof.key === row.endpointKey &&
      (!request.acceptedUser || Boolean(friend && !useFriendsStore.getState().isBlocked(friend.userId,friend.memberId) &&
        !useFriendsStore.getState().isSessionBlocked(friend.userId)));
  },claim);
}

async function sendStoredRequest(userId: string, q: string, requesterKey: string, fallbackSig: string | undefined,
    endpoint?: rendezvous.Endpoint, replyKey?: string, token?: string, deadline?: number): Promise<void> {
  try {
    if (secureStorageStatus().mode !== 'encrypted') return;
    const generation = friendContinuations.generation();
    const raw = await secureGetItem(useFriendsStore.persist.getOptions().name!);
    const requests = raw && JSON.parse(raw).state.requests;
    if (!Array.isArray(requests) || !requests.some(r => r.userId === userId && r.direction === 'incoming')) return;
    const chat = useFriendChatStore.getState();
    const saved = await secureGetItem(useFriendChatStore.persist.getOptions().name!);
    if (!saved || JSON.parse(saved).state.requesterQ[userId] !== q || !chat.requesterProof[userId] || useFriendChatStore.getState().requesterQ[userId] !== q) return;
    const authorized = () => {
      const friends = useFriendsStore.getState();
      return generation === friendContinuations.generation() && canInitiatePrivateRequest() &&
        useFriendChatStore.getState().requesterQ[userId] === q &&
        !friends.isSessionBlocked(userId) && friends.requests.some(r =>
          r.userId === userId && r.direction === 'incoming' && !friends.isBlocked(userId,r.memberId));
    };
    if (!authorized()) return;
    if (endpoint && replyKey && token && deadline !== undefined) {
      const now = Date.now();
      for (const [id,path] of acceptanceReturnPaths) {
        if (now >= path.until || !p2pMeshController.hasLiveNearbyToken(path.token)) acceptanceReturnPaths.delete(id);
      }
      const old = acceptanceReturnPaths.get(userId);
      if (now < deadline && (acceptanceReturnPaths.size < 64 || old) && (old?.q !== q || old.token !== token)) {
        const binding = await p2pMeshController.getNearbyBinding(token);
        const current = () => authorized() && Date.now() < deadline;
        if (!current()) return;
        const tried = acceptanceReturnPaths.get(userId);
        if (binding && p2pMeshController.hasLiveNearbyToken(token) && (tried?.q !== q || tried.token !== token) &&
            (acceptanceReturnPaths.size < 64 || tried)) {
          const sig = proof.endpointSignature('stored-nearby-v1',q,requesterKey+'|'+binding,endpoint);
          const wire = rendezvous.forReply({pub:1,frStored:1,q,sig,nearbyProof:1},replyKey);
          if (wire) {
            const path = {q,key:replyKey,token,binding,until:deadline,directBurst:0,submitted:false,receiptSignature:sig};
            acceptanceReturnPaths.set(userId,path);
            const submitted = await p2pMeshController.sendOnNearbyConnection(wire,token,binding,false,undefined,current);
            if (current() && acceptanceReturnPaths.get(userId) === path) path.submitted = submitted;
            // Retry the ordinary receipt only on a later authenticated request, even on a zero-link result.
            return;
          }
        }
      }
    }
    const sig = fallbackSig ?? proof.endpointSignature('stored',q,requesterKey,endpoint);
    const receipt = { pub: 1, frStored: 1, q, sig };
    const wire = replyKey ? rendezvous.forReply(receipt, replyKey) : receipt;
    if (wire) await p2pMeshController.sendPublic(wire,1,authorized);
  } catch { /* no durable receipt while persistence or radio is unavailable */ }
  finally { endpoint?.seed.fill(0); }
}

function handleStoredRequest(raw: unknown, now: number, privateReply: boolean): boolean {
  if (!raw || typeof raw !== 'object' || (raw as { frStored?: unknown }).frStored !== 1) return false;
  const { q, sig, nearbyProof } = raw as { q?: unknown; sig?: unknown; nearbyProof?: unknown };
  if (nearbyProof !== undefined) return true;
  if (!proof.enabled || !friendChatAllowed() || typeof q !== 'string' || !/^[0-9a-f]{32}$/.test(q)) return true;
  const st = useFriendChatStore.getState();
  const pending = st.pendingReqs[q];
  const retry = pending?.retry;
  const localKey = profileIdentity.publicKeyHex();
  if (retry && !!retry.proof.privateBox === privateReply && !retry.receivedAt && now <= pending.expiresAt && localKey &&
      proof.endpointVerified(retry.proof.key, 'stored', q, localKey, sig)) {
    st.notePendingReq(q, { ...pending, retry: { ...retry, receivedAt: now } });
    if (!privateReply || proof.receiptKey(pending.nid, now) === retry.proof.key) st.noteRequested(pending.nid, pending.at, pending.myNid);
  }
  return true;
}

async function receiveBoundStoredRequest(raw: Record<string,unknown>, token: string | undefined, generation: number): Promise<void> {
  const {q,sig} = raw;
  if (typeof sig !== 'string' || raw.nearbyProof !== 1 || typeof q !== 'string' || !/^[0-9a-f]{32}$/.test(q) || !token ||
      !canInitiatePrivateRequest() || !friendChatAllowed() ||
      !useFriendsStore.persist.hasHydrated() || !useFriendChatStore.persist.hasHydrated()) return;
  if (generation !== friendContinuations.generation()) return;
  const pending = useFriendChatStore.getState().pendingReqs[q];
  const local = profileIdentity.publicKeyHex();
  if (!local || !pending?.retry?.proof.privateBox || pending.retry.owner !== myUserId() ||
      Date.now() > pending.expiresAt) return;
  const binding = await p2pMeshController.getNearbyBinding(token);
  const now = Date.now();
  const chat = useFriendChatStore.getState();
  const latest = chat.pendingReqs[q];
  if (!binding || !p2pMeshController.hasLiveNearbyToken(token) || !canInitiatePrivateRequest() || !friendChatAllowed() ||
      generation !== friendContinuations.generation() || !latest?.retry?.proof.privateBox ||
      latest.retry.owner !== myUserId() || latest.retry.proof.key !== pending.retry.proof.key || now > latest.expiresAt ||
      !proof.endpointVerified(latest.retry.proof.key,'stored-nearby-v1',q,local+'|'+binding,sig)) return;
  const receiptAt = latest.retry.receivedAt ?? now;
  if (!latest.retry.receivedAt) {
    chat.notePendingReq(q,{...latest,retry:{...latest.retry,receivedAt:receiptAt}});
    if (proof.receiptKey(latest.nid,now) === latest.retry.proof.key) chat.noteRequested(latest.nid,latest.at,latest.myNid);
  }
  if (!friendContinuations.mayGrant(latest.at)) return;
  friendContinuations.grant({requestId:q, endpointKey:latest.retry.proof.key, token, binding, receiptSignature:sig},
    now,receiptAt,Math.min(latest.expiresAt,latest.at+rendezvous.WINDOW),!!latest.acceptedUser);
}

function canInitiatePrivateRequest(): boolean {
  return roomAllowed() && useAppStore.persist.hasHydrated() && announcesPresence(useAppStore.getState().visibility) &&
    secureStorageStatus().mode === 'encrypted';
}

function requestNoHandoffDelay(misses: number): number {
  return Math.min(750 * 2 ** Math.min(Math.max(0, misses - 1), 4), 10_000);
}

export async function retryFriendRequests(now: number, linkUp: boolean, heardNid?: number, newDirectContact = false): Promise<void> {
  if (!roomAllowed() || !useFriendChatStore.persist.hasHydrated()) return;
  for (const [q, pending] of Object.entries(useFriendChatStore.getState().pendingReqs)) {
    const r = pending.retry;
    if (!r || r.receivedAt) continue;
    const privateBox = r.proof.privateBox === true;
    if (privateBox && (!rendezvous.enabled || !canInitiatePrivateRequest())) continue;
    if (!privateBox && heardNid !== undefined && pending.nid !== heardNid) continue;
    if (now - pending.at > 90000) {
      // Keep the nonce available for delayed acceptance. Release the UI row for an explicit new attempt.
      const st = useFriendChatStore.getState();
      if (st.requested[pending.nid] === pending.at) {
        const requested = { ...st.requested };
        delete requested[pending.nid];
        useFriendChatStore.setState({ requested });
      }
      continue;
    }
    const zeroHandoffs = r.zeroHandoffs ?? 0;
    const minDelay = zeroHandoffs ? requestNoHandoffDelay(zeroHandoffs) :
      privateBox ? ([1500, 5000, 10000, 20000, 30000][r.attempts - 1] ?? Infinity) : (r.attempts === 1 ? 1500 : 5000);
    const sinceLast = now - r.lastAt;
    // An anonymous sighting can wake one ciphertext to the original key; it never changes the target or acknowledges delivery.
    const early = privateBox && newDirectContact && linkUp && !r.earlyWake && sinceLast >= 750 && sinceLast < minDelay;
    if (r.owner !== profileIdentity.userId() || r.attempts >= (privateBox ? 6 : 3) ||
        (!privateBox && zeroHandoffs >= 3) || now < pending.at ||
        (!early && sinceLast < minDelay) || (!linkUp && now < r.nextAt) || (!privateBox && proof.receiptKey(pending.nid, now) !== r.proof.key)) continue;
    const next = { ...pending, retry: { ...r, ...(early ? { earlyWake: true as const } : {}), attempts: r.attempts + 1, lastAt: now, nextAt: now + 10000 } };
    useFriendChatStore.getState().notePendingReq(q, next);
    if (!(await persistedAttempt(q, next.retry.attempts)) ||
        useFriendChatStore.getState().pendingReqs[q] !== next || !roomAllowed() ||
        (privateBox ? !canInitiatePrivateRequest() : proof.receiptKey(pending.nid, Date.now()) !== r.proof.key)) continue;
    const body = { ...makeFriendBody('req', pending.nid, r.pkt, pending.at, undefined, q), binding: r.proof };
    const packet = privateBox ? rendezvous.forRequest({...body, nearbyReceipt:1}, r.proof.key) : body;
    if (!packet) continue;
    const sent = await p2pMeshController.sendPublic(packet, 1);
    const chat = useFriendChatStore.getState();
    if (chat.pendingReqs[q] === next) {
      if (sent?.links === 0) {
        chat.notePendingReq(q, { ...next, retry: { ...next.retry, attempts: r.attempts,
          zeroHandoffs: zeroHandoffs + 1, nextAt: now + requestNoHandoffDelay(zeroHandoffs + 1) } });
      } else if (zeroHandoffs) {
        chat.notePendingReq(q, { ...next, retry: { ...next.retry, zeroHandoffs: 0 } });
      }
    }
    if (sent && sent.links > 0 && (!privateBox || proof.receiptKey(pending.nid, now) === r.proof.key) && useFriendChatStore.getState().pendingReqs[q]) {
      useFriendChatStore.getState().noteRequested(pending.nid, pending.at, sent.senderId);
    }
    break; // one control replay per flush
  }
}

/** Sends a signed friend request to one anonymous nearby phone (by its rotating Nearby id). */
export async function sendNearbyFriendRequest(nearbyId: number): Promise<NearbyRequestResult> {
  if (!roomAllowed()) return { ok: false, reason: 'not_allowed' };
  const now = Date.now();
  const targetKey = proof.receiptKey(nearbyId, now);
  if (consentMeshNearbyAuth && !targetKey) return { ok: false, reason: 'identity' };
  if (proof.privatePeer(nearbyId, now) && !canInitiatePrivateRequest()) return { ok: false, reason: 'not_allowed' };
  if (proof.conflictingKey(nearbyId, now)) return { ok: false, reason: 'radio' };
  if (!targetKey && Object.values(useFriendChatStore.getState().pendingReqs).some(row =>
      row.nid === nearbyId && row.retry && now >= row.at && now - row.at <= 90000)) {
    return { ok: false, reason: 'queued' };
  }
  if (targetKey) {
    const matching = Object.entries(useFriendChatStore.getState().pendingReqs).find(([, row]) =>
      row.nid === nearbyId && row.retry?.proof.key === targetKey && now >= row.at && now - row.at <= 90000);
    if (matching) {
      const [existingQ] = matching;
      await retryFriendRequests(now, true, nearbyId);
      const current = useFriendChatStore.getState().pendingReqs[existingQ];
      if (current?.retry?.receivedAt) return { ok: true, links: 0, confirmed: true };
      if (acceptanceArrived(existingQ)) return { ok: true, links: 0, confirmed: true };
      return { ok: false, reason: 'queued' };
    }
  }
  if (!sendGuard.accept(String(nearbyId), now)) return { ok: false, reason: 'rate' };
  const qr = await myQr();
  if (!qr) return { ok: false, reason: 'identity' };
  const pkt = buildSignedFriendWirePacket('friend_req', nearbyTarget(nearbyId), qr, now);
  if (!pkt) return { ok: false, reason: 'identity' };
  // Bookkeeping BEFORE the radio send: a fast ack can arrive while sendPublic is still awaiting (race, ChatGPT P0).
  const q = newRequestId();
  const st = useFriendChatStore.getState();
  const myNid = p2pMeshController.getNearbySenderId(now);
  const binding = targetKey && secureStorageStatus().mode === 'encrypted' ? proof.signRequest(q, targetKey, pkt, proof.privatePeer(nearbyId, now)) : null;
  if (targetKey && !binding) return { ok: false, reason: 'identity' };
  if (targetKey && (!roomAllowed() || proof.receiptKey(nearbyId, Date.now()) !== targetKey)) return { ok: false, reason: 'radio' };
  const retry = binding ? { owner: myUserId(), proof: binding, pkt, attempts: 1, lastAt: now, nextAt: now + 2000 } : undefined;
  if (binding) {
    for (const [oldQ, old] of Object.entries(st.pendingReqs)) {
      if (old.nid === nearbyId && old.retry?.proof.key === targetKey) st.dropPendingReq(oldQ);
    }
  }
  st.notePendingReq(q, { nid: nearbyId, myNid, at: now, expiresAt: now + REQUEST_ANSWER_MS, ...(retry ? { retry } : {}) });
  if (!binding) st.noteRequested(nearbyId, now, myNid);
  if (binding && (!(await persistedAttempt(q, 1)) || !roomAllowed() || proof.receiptKey(nearbyId, Date.now()) !== targetKey)) {
    st.failPendingReq(q);
    return { ok: false, reason: 'identity' };
  }
  const body = { ...makeFriendBody('req', nearbyId, pkt, now, undefined, q), ...(binding ? { binding } : {}) };
  const packet = binding?.privateBox ? rendezvous.forRequest({...body, nearbyReceipt:1}, binding.key) : body;
  if (!packet) {
    st.failPendingReq(q);
    return { ok: false, reason: 'identity' };
  }
  const res = await p2pMeshController.sendPublic(packet, binding ? 1 : undefined);
  if (binding && (acceptanceArrived(q) || useFriendChatStore.getState().pendingReqs[q]?.retry?.receivedAt)) return { ok: true, links: res?.links ?? 0, confirmed: true };
  if (!res || res.links <= 0) {
    const chat = useFriendChatStore.getState();
    // A confirmed zero-link attempt keeps the durable intent and spends only the short failure backoff.
    const pending = chat.pendingReqs[q];
    if (res?.links === 0 && pending) {
      sendGuard.noHandoff(String(nearbyId), now);
      if (pending.retry?.attempts === 1 && pending.retry.lastAt === now && !pending.retry.receivedAt) {
        chat.notePendingReq(q, { ...pending, retry: { ...pending.retry, attempts: 0,
          zeroHandoffs: 1, nextAt: now + requestNoHandoffDelay(1) } });
      }
    }
    if (!binding) chat.failPendingReq(q);
    return { ok: false, reason: binding ? 'queued' : 'radio' };
  }
  if ((binding || res.senderId !== myNid) && useFriendChatStore.getState().pendingReqs[q]) useFriendChatStore.getState().noteRequested(nearbyId, now, res.senderId);
  return { ok: true, links: res.links };
}

/** Sends the signed ack on every route we have: the public Nearby channel (if the request came that way) and the group mesh. */
async function transmitAck(userId: string, ack: { nid: number; rid?: number; q?: string; mesh?: number; proof?: string; replyKey?: string }): Promise<{ ok: boolean; mesh: boolean }> {
  let ok = false;
  if (ack.nid) {
    const qr = await myQr();
    const now = Date.now();
    const pkt = qr ? buildSignedFriendWirePacket('friend_ack', userId, qr, now) : null;
    if (pkt) {
      const body = { ...makeFriendBody('ack', ack.nid, pkt, now, ack.rid, ack.q), ...(ack.proof ? { approval: ack.proof } : {}) };
      if (ack.replyKey && !rendezvous.enabled) return { ok: false, mesh: false };
      const wire = ack.replyKey ? rendezvous.forReply(body, ack.replyKey) : body;
      const path = acceptanceReturnPaths.get(userId);
      if (path && (now >= path.until || !p2pMeshController.hasLiveNearbyToken(path.token))) acceptanceReturnPaths.delete(userId);
      else if (wire && path?.submitted && path.q === ack.q && path.key === ack.replyKey) {
        // Give the authenticated direct path a bounded turn before ordinary fallback. The signed return confirmation still owns completion.
        if (path.directBurst < DIRECT_ACCEPTANCE_BURST) {
          path.directBurst++;
          const current = () => {
            const friend = findFriend(userId);
            const stored = useFriendChatStore.getState().pendingAcks[userId];
            const friends = useFriendsStore.getState();
            return friendChatAllowed() && secureStorageStatus().mode === 'encrypted' && Date.now() < path.until &&
              acceptanceReturnPaths.get(userId) === path && stored?.q === path.q && stored.replyKey === path.key &&
              !!friend && !friends.isBlocked(userId,friend.memberId) && !friends.isSessionBlocked(userId);
          };
          const ok = await p2pMeshController.sendOnNearbyConnection(wire,path.token,path.binding,false,
            {requestId:path.q,receiptSignature:path.receiptSignature},current);
          if (!ok) path.directBurst = DIRECT_ACCEPTANCE_BURST;
          return {ok,mesh:false};
        }
        path.directBurst = 0;
      }
      const res = wire && await p2pMeshController.sendPublic(wire, ack.replyKey ? 1 : undefined);
      ok = Boolean(res && res.links > 0);
    }
  }
  let mesh = false;
  const friend = findFriend(userId);
  if (friend && !ack.proof && (ack.mesh ?? 0) < ACK_MESH_MAX_TRIES) {
    try {
      mesh = await dispatchFriendPacketOverMesh('friend_ack', {
        v: 1, userId: friend.userId, name: friend.displayName, role: friend.role, ed25519Pk: friend.ed25519PublicKeyHex ?? '',
        ...(friend.x25519PublicKey ? { x25519Pk: friend.x25519PublicKey } : {}), memberId: friend.memberId, ts: Date.now(),
      });
    } catch { mesh = false; }
  }
  return { ok: ok || mesh, mesh };
}

let privateAcceptanceSendingTo: string | null = null;
let privateAcceptanceTimer: ReturnType<typeof setTimeout> | undefined;
let privateAcceptanceWakeAt = Infinity;
const privateAcceptanceBudget = new PrivateAcceptanceBudget();

function privateAcceptanceRows(now: number) {
  return Object.entries(useFriendChatStore.getState().pendingAcks)
    .filter(([id, ack]) => !!ack.replyKey && !!ack.q && now <= ack.until && findFriend(id))
    .sort(([, a], [, b]) => a.nextAt - b.nextAt);
}

export function stopPrivateAcceptanceWake(): void {
  if (privateAcceptanceTimer !== undefined) clearTimeout(privateAcceptanceTimer);
  privateAcceptanceTimer = undefined;
  privateAcceptanceWakeAt = Infinity;
}

function schedulePrivateAcceptances(): void {
  if (privateAcceptanceSendingTo !== null || !p2pMeshController.isRunning() || !rendezvous.enabled ||
      !friendChatAllowed() || secureStorageStatus().mode !== 'encrypted') return;
  const now = Date.now();
  const next = privateAcceptanceRows(now)[0]?.[1];
  if (!next) return stopPrivateAcceptanceWake();
  const at = Math.max(now + 1, next.nextAt, privateAcceptanceBudget.availableAt(now));
  if (at === privateAcceptanceWakeAt) return;
  stopPrivateAcceptanceWake();
  privateAcceptanceWakeAt = at;
  privateAcceptanceTimer = setTimeout(() => {
    stopPrivateAcceptanceWake();
    void flushPrivateFriendAcks();
  }, at - now);
}

export async function flushPrivateFriendAcks(now: number = Date.now(), linkUp = false): Promise<boolean> {
  if (privateAcceptanceSendingTo !== null || !rendezvous.enabled || !friendChatAllowed() ||
      !p2pMeshController.isRunning() || secureStorageStatus().mode !== 'encrypted' || !useFriendChatStore.persist.hasHydrated() ||
      !useFriendsStore.persist.hasHydrated()) return false;
  const due = privateAcceptanceRows(now).find(([, ack]) => duePrivateAcceptance(ack, now, linkUp));
  if (!due || !privateAcceptanceBudget.take(now)) {
    schedulePrivateAcceptances();
    return false;
  }
  const [userId, ack] = due;
  privateAcceptanceSendingTo = userId;
  const friend = findFriend(userId);
  let sent = false;
  try {
    const savedAck = await secureGetItem(useFriendChatStore.persist.getOptions().name!);
    const savedFriends = await secureGetItem(useFriendsStore.persist.getOptions().name!);
    if (friend && useFriendChatStore.getState().pendingAcks[userId] === ack && findFriend(userId) === friend &&
        friend.x25519PublicKey === ack.replyKey && friend.ed25519PublicKeyHex &&
        !useFriendsStore.getState().isBlocked(userId, friend.memberId) && friendChatAllowed() &&
        savedAck && JSON.parse(savedAck).state.pendingAcks[userId]?.q === ack.q && savedFriends &&
        JSON.parse(savedFriends).state.friends.some((f: FriendContact) => f.userId === userId &&
          f.ed25519PublicKeyHex === friend.ed25519PublicKeyHex && f.x25519PublicKey === ack.replyKey)) {
      sent = (await transmitAck(userId, ack)).ok;
    }
    return sent;
  } catch {
    return false;
  } finally {
    const st = useFriendChatStore.getState();
    // The local hand-off never clears a pending acceptance. Its verified confirmation may arrive during send.
    if (st.pendingAcks[userId] === ack) st.setPendingAck(userId, nextPrivateAcceptance(ack, now, sent, linkUp && ack.nextAt > now));
    privateAcceptanceSendingTo = null;
    schedulePrivateAcceptances();
  }
}

/**
 * After "Accept" (Friends or Requests screen): seeds the chat and, if the request came over Nearby, answers it the same
 * way — repeated until the requester confirms (they may be out of range for a moment, or restart the app).
 */
export async function sendNearbyFriendAck(userId: string): Promise<boolean> {
  if (findFriend(userId)) seedFriendChat(userId);
  const st = useFriendChatStore.getState();
  // A request that came by QR / the group mesh has no Nearby id (nid 0): the ack still goes out on the group-mesh route and
  // is kept (persisted) and retried like the Nearby one.
  const nearbyId = st.requesterNearbyId[userId] ?? 0;
  if (!friendChatAllowed() || (!nearbyId && !findFriend(userId))) return false;
  const now = Date.now();
  const q = st.requesterQ[userId];
  const ack = { ...(st.requesterReplyKey[userId] ? { replyKey: st.requesterReplyKey[userId] } : {}), nid: nearbyId, rid: st.requesterRid[userId], ...(q ? { q } : {}), ...(st.requesterProof[userId] ? { proof: st.requesterProof[userId] } : {}), until: now + ACK_RETRY_FOR_MS, nextAt: now + ACK_RETRY_MS, tries: 0, mesh: 0 };
  if (ack.replyKey) {
    const old = st.pendingAcks[userId];
    if (old?.q !== ack.q || old?.replyKey !== ack.replyKey) st.setPendingAck(userId, { ...ack, nextAt: now });
    return flushPrivateFriendAcks(now);
  }
  st.setPendingAck(userId, ack);
  const res = await transmitAck(userId, ack);
  const latest = useFriendChatStore.getState();
  if (res.mesh && latest.pendingAcks[userId] === ack) latest.setPendingAck(userId, { ...ack, mesh: 1 });
  return res.ok;
}

export type FriendDmResult =
  | { ok: true; links: number; queued: boolean }
  | { ok: false; reason: 'not_friend' | 'no_key' | 'empty' | 'radio' | 'not_allowed' | 'queue_full' };

async function transmitDmRadio(body: FriendDmBody, opts: { direct?: boolean } = {}): Promise<number> {
  // Port of RoamMesh 5.1 F6 (write-ahead): the ratchet state that sealed this frame is on disk before the frame is on
  // the air (radio first, then the bridge in transmitDm). A crash can then never resurrect a used sending chain.
  // 1.4.0 Smart Courier: a friend who advertised `carry` gets the sealed DM on the courier channel (it can cross
  // phones that are not in direct range); every third retry (and any failure) uses the classic Nearby route.
  try {
    const item = useFriendChatStore.getState().outbox[body.id];
    if (!opts.direct && body.r && body.cs && preferFriendCarry(peerCap(body.to)?.carry === 1, item?.tries ?? 1)) {
      const courier = await p2pMeshController.sendFriendCarry(body);
      if (courier && courier.links > 0) return courier.links;
    }
  } catch { /* fall back to the classic route */ }
  const res = await p2pMeshController.sendPublic(body);
  return res ? res.links : 0;
}

// ---- 1.4.0 / 11.9.0 (t577u): the same sealed messages also travel through the internet bridge -----------------------
let bridgeTagSig = '';
/** Computes every friend's private rendezvous tags (today + yesterday) and hands them to the bridge. Cheap; cached by content. */
export async function refreshFriendBridgeTags(now: number = Date.now()): Promise<void> {
  try {
    // Stage 1 H3: the bridge polls a friend tag only once frames on it can be opened (sessions and identity loaded);
    // before, the first poll after a restart fetched the mailbox, moved the cursor past it and dropped every frame.
    await ensureFriendKeys();
    const entries: Array<{ tag: string; key: string }> = [];
    for (const f of useFriendsStore.getState().friends) {
      const key = f.x25519PublicKey ? directKeys.friendBridgeKey(f.x25519PublicKey) : null;
      if (!key) continue;
      for (const tag of friendTagsFor(key, now)) entries.push({ tag, key });
    }
    bridgeTagDay = utcDayIndex(now);
    const sig = tagSetSignature(entries.map((e) => e.tag));
    if (sig === bridgeTagSig) return;
    bridgeTagSig = sig;
    p2pMeshController.setFriendBridgeTags?.(entries.slice(0, FRIEND_BRIDGE_MAX_TAGS));
  } catch { /* the radio route still works */ }
}
/** UTC day of the last tag refresh (the rendezvous tags are per UTC day). */
let bridgeTagDay = -1;
/** Stage 1 H1: on the first outbox tick of a new UTC day the bridge moves to that day's tags without waiting for a send. */
function refreshFriendBridgeTagsOnNewDay(now: number): void {
  if (utcDayIndex(now) !== bridgeTagDay) void refreshFriendBridgeTags(now);
}
/**
 * Stage 1 H1 (= RoamMesh D1): a friend added while the bridge was already online was not polled until this phone sent a
 * DM, so the friend's first DM waited minutes. The tags now follow the friends list. Returns an unsubscribe.
 */
export function startFriendBridgeTagSync(): () => void {
  return useFriendsStore.subscribe((s, prev) => {
    if (s.friends !== prev.friends) void refreshFriendBridgeTags();
  });
}
// Routing evidence is independent of presentation presence, which can merge direct, relayed and group signals.
const DIRECT_RADIO_TRANSPORTS = new Set(['ble', 'multipeer', 'nearby', 'lan_udp', 'wifi_aware', 'wifi_direct']);
type DirectHearing = {
  at: number; key: string; memberId: number; transport?: string; lanAt?: number;
  fast?: { at: number; transport: string; owner: NonNullable<ReturnType<typeof captureOperationOrigin>> };
};
const directFriendHearings = new Map<string, DirectHearing>();
const directHearingLimit = 250;

function noteDirectFriendHearing(friend: FriendContact, at: number, hops: number, transport?: string): void {
  const key = friend.x25519PublicKey;
  // This app's public ingress only delivers radio frames. Mailbox deliveries explicitly use 'internet'.
  if (hops !== 1 || (transport !== undefined && !DIRECT_RADIO_TRANSPORTS.has(transport)) || !key) return;
  const previous = directFriendHearings.get(friend.userId);
  if (at < (previous?.at ?? 0)) return;
  const previousLan = previous?.key === key ? previous.lanAt : undefined;
  directFriendHearings.delete(friend.userId);
  // Different radios can report the same contact. Never extend a fast hearing using a BLE timestamp.
  const owner = captureOperationOrigin();
  const fast = owner && transport && LIVE_TRANSPORTS.has(transport) ? { at, transport, owner } :
    previous?.key === key && previous.memberId === friend.memberId && previous.fast &&
    validCallHearing(at,previous.fast.at) && operationOriginCurrent(previous.fast.owner) ? previous.fast : undefined;
  directFriendHearings.set(friend.userId, {
    at, key, memberId:friend.memberId, transport, fast, lanAt: transport === 'lan_udp' ? at : previousLan,
  });
  // UDP has no connected event. Only the authenticated callers below can wake this friend's
  // already consented acceptance when LAN contact starts or resumes after silence.
  if (transport === 'lan_udp' && (previousLan === undefined || at - previousLan > FRIEND_NEARBY_WINDOW_MS) &&
      privateAcceptanceSendingTo !== friend.userId && rendezvous.enabled && friendChatAllowed() &&
      p2pMeshController.isRunning() && secureStorageStatus().mode === 'encrypted' &&
      useFriendsStore.persist.hasHydrated() && useFriendChatStore.persist.hasHydrated()) {
    const state = useFriendChatStore.getState();
    const ack = state.pendingAcks[friend.userId];
    if (ack?.replyKey === key && ack.q) {
      const wakeAt = earliestPrivateAcceptanceWake(ack, at);
      if (wakeAt < ack.nextAt && wakeAt <= ack.until) {
        state.setPendingAck(friend.userId, { ...ack, nextAt: wakeAt, lastWakeAt: wakeAt });
        schedulePrivateAcceptances();
      }
    }
  }
  if (directFriendHearings.size > directHearingLimit) {
    const oldest = directFriendHearings.keys().next().value;
    if (oldest !== undefined) directFriendHearings.delete(oldest);
  }
}

function recentDirectFriendHearing(friend: FriendContact | undefined, now: number): number | null {
  const hearing = friend && directFriendHearings.get(friend.userId);
  if (!hearing || hearing.key !== friend?.x25519PublicKey || hearing.at > now || now - hearing.at > FRIEND_NEARBY_WINDOW_MS) return null;
  return hearing.at;
}

/**
 * 1.4.0 / 11.9.0 (t577u, Juman): the friend bridge lives inside the radio session (a throwaway "solo" session when the
 * user has no group). If that session has not been started yet (cold start, radio never opened) and the user has not
 * switched the radio off (ensureMeshRadio respects that), start it now so a 1:1 friend with no shared group can still be reached over the internet.
 */
async function ensureBridgeSession(): Promise<void> {
  try {
    if (p2pMeshController.isRunning?.()) return;
    const app = useAppStore.getState();
    if (!app.onboardingComplete) return; // ensureMeshRadio itself respects the user's radio-off switch
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ensureMeshRadio } = require('@/engines/MeshSession') as { ensureMeshRadio: () => Promise<boolean> };
    await ensureMeshRadio();
  } catch { /* the queue keeps the message; the bridge-online listener re-sends it */ }
}
/** Offers a sealed body to the internet bridge when the rules say so. true = handed to the bridge upload queue. */
async function bridgeSend(
  body: object,
  friendUserId: string,
  previousAttempts: number,
  local?: { body?: FriendDmBody; radioMiss: boolean },
): Promise<boolean> {
  try {
    const friend = findFriend(friendUserId);
    if (!friend?.x25519PublicKey) return false;
    const now = Date.now();
    const lastNearbyMs = local?.radioMiss ? null : recentDirectFriendHearing(friend, now);
    if (!bridgeRouteWanted({ bridgeUsable: true, tries: previousAttempts, lastNearbyMs, now })) return false;
    if (!p2pMeshController.isFriendBridgeUsable?.()) await ensureBridgeSession();
    if (!p2pMeshController.isFriendBridgeUsable?.()) return false;
    await refreshFriendBridgeTags();
    const key = directKeys.friendBridgeKey(friend.x25519PublicKey);
    if (!key) return false;
    if (local?.body && useFriendChatStore.getState().outbox[local.body.id]?.body !== local.body) return false;
    return (await p2pMeshController.sendFriendBridge?.(body, key)) === true;
  } catch { return false; }
}

const transmittingDmIds = new Set<string>();

/**
 * A5 r6 final correction (owner decision 2026-12-08, item 1): a queued private message names its originating identity
 * (`from`, the user id of the signing key it was sealed under). Once this phone's active identity is known and is another
 * one (a restore replaced it), the message belongs to a superseded identity: never transmitted.
 */
function dmFromSupersededIdentity(body: FriendDmBody): boolean {
  return !!body.from && myUserId() !== '' && !isMyUserId(body.from);
}

async function transmitDm(body: FriendDmBody, previousAttempts: number, linkWake = false): Promise<number> {
  if (transmittingDmIds.has(body.id) || useFriendChatStore.getState().outbox[body.id]?.body !== body) return 0;
  if (dmFromSupersededIdentity(body)) return 0;
  transmittingDmIds.add(body.id);
  try {
    // The ordinary sealed route gets the first attempt and stays preferred once the peer is heard directly.
    const direct = linkWake || previousAttempts === 0 || recentDirectFriendHearing(findFriend(body.to), Date.now()) !== null;
    if (body.r) {
      communicationQa('dm_ratchet_wait',body.id,0);
      if (!await ensureFriendSessionCheckpoint()) return 0;
      communicationQa('dm_ratchet_ready',body.id,0);
    }
    const radio = await transmitDmRadio(body, { direct });
    // A receipt can remove this frame while the radio send or bridge setup is in flight.
    if (useFriendChatStore.getState().outbox[body.id]?.body !== body) return radio;
    const bridged = await bridgeSend(body, body.to, previousAttempts, { body, radioMiss: radio === 0 });
    return Math.max(radio, bridged ? 1 : 0);
  } finally {
    transmittingDmIds.delete(body.id);
    resumeLinkFlush();
  }
}

/**
 * Private 1:1 message to a friend over Nearby radio, sealed end-to-end with the X25519 direct key. Always kept in the
 * outbox until the friend confirms it, so a message typed while nobody is in range is delivered when they come back.
 */
export async function sendFriendDm(userId: string, text: string, replyTo?: { id: string; text: string }): Promise<FriendDmResult> {
  if (!friendChatAllowed()) return { ok: false, reason: 'not_allowed' };
  const clean = text.trim().slice(0, FRIEND_DM_MAX_TEXT);
  if (!clean) return { ok: false, reason: 'empty' };
  const friend = findFriend(userId);
  if (!friend) return { ok: false, reason: 'not_friend' };
  await ensureFriendKeys();
  const me = useAppStore.getState().profile;
  const now = Date.now();
  const id = Crypto.randomUUID();
  // 1.2.1 (t511u/t512u): our current profile name rides along, sealed, so the friend never sees a stale/guest name.
  const myName = cleanFriendName(me.displayName);
  const re = replyTo ? { id: replyTo.id.slice(0, 64), s: replyTo.text.slice(0, FRIEND_REPLY_SNIPPET) } : undefined;
  const payload: Fdm3Payload = { k: 'm', rr: 1, t: clean, ...(myName ? { n: myName } : {}), ...(re ? { re } : {}) };
  // Old friends get the plain sealed text (a reply shows as a quoted first line).
  const legacyText = re ? `\u21aa "${re.s.replace(/\s+/g, ' ').slice(0, 60)}"\n${clean}` : clean;
  const body = buildDmBody(friend, id, now, payload, legacyText.slice(0, FRIEND_DM_MAX_TEXT));
  if (!body) return { ok: false, reason: 'no_key' };
  const st = useFriendChatStore.getState();
  // Queue first: a message that does not fit is refused (the user sees it), never silently dropped later.
  if (!st.queue({ id, userId: friend.userId, body, firstAt: now, tries: 1, nextAt: now + outboxRetryDelay(1), pl: JSON.stringify(payload) })) {
    return { ok: false, reason: 'queue_full' };
  }
  if (communicationQaEnabled) {
    communicationQa('dm_queue',id,new TextEncoder().encode(clean).length,new TextEncoder().encode(JSON.stringify(body)).length);
  }
  st.add(friend.userId, { id, mine: true, text: clean, ts: now, links: 0, st: 'pending', ...(re ? { re } : {}), ...(body.r ? { fs: true, requestsRead: true } : {}) });
  const links = await transmitDm(body, 0);
  if (links > 0) useFriendChatStore.getState().setStatus(friend.userId, id, 'sent');
  return { ok: true, links, queued: links === 0 };
}

/** Manual retry of a message that gave up (24 h without a receipt). */
export async function retryFriendDm(userId: string, id: string): Promise<boolean> {
  const msg = (useFriendChatStore.getState().chats[userId] ?? []).find((m) => m.id === id && m.mine);
  if (!msg) return false;
  const res = await sendFriendDm(userId, msg.text, msg.re ? { id: msg.re.id, text: msg.re.s } : undefined);
  if (res.ok) {
    const st = useFriendChatStore.getState();
    useFriendChatStore.setState({ chats: { ...st.chats, [userId]: (st.chats[userId] ?? []).filter((m) => m.id !== id) } });
  }
  return res.ok;
}

export type FriendControlResult = { ok: true } | { ok: false; reason: 'not_friend' | 'not_supported' | 'not_allowed' | 'window' };

/** 1.3.0 / 11.8.0 chat parity: react / edit / delete-for-everyone on a 1:1 friend chat (friends on 1.3.0+ only). */
export async function sendFriendControl(
  userId: string,
  ctl: { k: 'react'; id: string; e: string } | { k: 'edit'; id: string; t: string } | { k: 'del'; id: string },
): Promise<FriendControlResult> {
  if (!friendChatAllowed()) return { ok: false, reason: 'not_allowed' };
  const friend = findFriend(userId);
  if (!friend) return { ok: false, reason: 'not_friend' };
  await ensureFriendKeys();
  const now = Date.now();
  const msg = (useFriendChatStore.getState().chats[userId] ?? []).find((m) => m.id === ctl.id);
  if (!msg || msg.del || msg.sys) return { ok: false, reason: 'window' };
  const clean = ctl.k === 'edit' ? { ...ctl, t: ctl.t.trim().slice(0, FRIEND_DM_MAX_TEXT) } : ctl;
  if (clean.k === 'edit' && !clean.t) return { ok: false, reason: 'window' };
  const before = useFriendChatStore.getState().chats[userId] ?? [];
  useFriendChatStore.getState().applyControl(userId, clean, true, now);
  if ((useFriendChatStore.getState().chats[userId] ?? []) === before) return { ok: false, reason: 'window' };
  if (!friendSupportsV3(userId)) return { ok: true }; // local only (e.g. my own reaction note) — never sent in plain
  const ok = await sendHiddenPayload(friend, clean);
  return ok ? { ok: true } : { ok: false, reason: 'not_supported' };
}

let flushing = false;
let waitingForLinkFlush = false;
/** A link wake that arrived while the radio controller was not running (stop/start window); runs once it runs again. */
let linkWakeWhileStopped = false;
let linkFlushScheduled = false;
const OUTBOX_FLUSH_BATCH = 20;

type AuthenticatedOutboxWake = { item: FriendOutboxItem; owner: string; key: string; route: DirectRoute };
const authenticatedOutboxWakes = new Map<string, AuthenticatedOutboxWake>();

function wakeAuthenticatedOutbox(userId: string, owner: string, key: string, route: DirectRoute): void {
  const {outbox} = useFriendChatStore.getState();
  // The current outbox bounds this work. An item already attempted by the active
  // flush will have a different snapshot and won't be retried again on this wake.
  for (const [id, wake] of authenticatedOutboxWakes) {
    if (outbox[id] !== wake.item) authenticatedOutboxWakes.delete(id);
  }
  for (const item of Object.values(outbox)) {
    if (item.userId === userId && !item.hidden) authenticatedOutboxWakes.set(item.id, {item, owner, key, route});
  }
  resumeLinkFlush();
}

function authenticatedWakeIsCurrent(wake: AuthenticatedOutboxWake): boolean {
  const now = Date.now();
  const friend = findFriend(wake.item.userId);
  if (!friend || !friendChatAllowed() || myUserId() !== wake.owner ||
      now - wake.item.firstAt > OUTBOX_GIVE_UP_MS || directFriendKey(friend) !== wake.key ||
      useFriendsStore.getState().isBlocked(friend.userId, friend.memberId)) return false;
  const live = directLinks.verified(friend.userId,wake.key,now);
  return live?.token === wake.route.token && live.binding === wake.route.binding &&
    p2pMeshController.hasLiveNearbyToken(live.token);
}

function resumeLinkFlush(): void {
  if (linkFlushScheduled || flushing || transmittingDmIds.size ||
      (!waitingForLinkFlush && !authenticatedOutboxWakes.size)) return;
  linkFlushScheduled = true;
  setTimeout(() => {
    linkFlushScheduled = false;
    // Leave both wakes latched if another send started before the callback ran.
    if (flushing || transmittingDmIds.size) return;
    if (authenticatedOutboxWakes.size) {
      const batch = new Map([...authenticatedOutboxWakes].slice(0, OUTBOX_FLUSH_BATCH));
      for (const id of batch.keys()) authenticatedOutboxWakes.delete(id);
      void flushFriendOutboxBatch(Date.now(), false, 'link', batch).catch(() => {}).finally(resumeLinkFlush);
      return;
    }
    waitingForLinkFlush = false;
    void flushFriendOutbox(Date.now(), true).catch(() => {});
  }, 0);
}
/**
 * Re-sends due outbox messages and pending acks. Called every few seconds by the Nearby service while the radio runs
 * and whenever a new radio link comes up (`force` = ignore back-off once).
 * B3.4 task A (device: a burst of equal-size friend frames on every start): `trigger` 'bridge' (the internet bridge
 * became usable) forces only the queued messages. Pending receipts (kept 24 h) and acks keep their own schedule: the
 * Worker keeps the receipts uploaded earlier, and acks never use the bridge. A radio link-up ('link') forces all.
 */
export function flushFriendOutbox(now: number = Date.now(), force = false, trigger: 'link' | 'bridge' = 'link'): Promise<number> {
  return flushFriendOutboxBatch(now, force, trigger);
}

async function flushFriendOutboxBatch(now: number, force: boolean, trigger: 'link' | 'bridge',
    authenticatedWakes?: ReadonlyMap<string, AuthenticatedOutboxWake>): Promise<number> {
  if (!authenticatedWakes) scheduleNativeAttachments();
  const privateAcceptance = authenticatedWakes ? false : flushPrivateFriendAcks(now).catch(() => false);
  if (!friendChatAllowed()) return 0;
  if (!p2pMeshController.isRunning()) {
    // Keep the wake instead of losing it: the first flush after the radio runs again (the 5 s tick at the latest) is forced.
    if (force && trigger === 'link' && !authenticatedWakes) linkWakeWhileStopped = true;
    return 0;
  }
  if (linkWakeWhileStopped && !authenticatedWakes) {
    linkWakeWhileStopped = false;
    force = true;
    trigger = 'link';
  }
  const linkWake = force && trigger === 'link';
  if (flushing || (linkWake && transmittingDmIds.size > 0)) {
    waitingForLinkFlush ||= linkWake;
    return 0;
  }
  refreshFriendBridgeTagsOnNewDay(now);
  flushing = true;
  let sent = 0;
  const forceSchedules = force && trigger === 'link';
  try {
    if (!authenticatedWakes) {
      const st = useFriendChatStore.getState();
      if (proof.enabled) await retryFriendRequests(now, forceSchedules);
      for (const id of expiredOutboxIds(st.outbox, now)) {
        const item = st.outbox[id]!;
        st.dequeue(id);
        st.setStatus(item.userId, id, 'failed');
      }
    }
    const items = authenticatedWakes
      ? [...authenticatedWakes.values()].map(wake => wake.item)
      : force
        ? Object.values(useFriendChatStore.getState().outbox).sort((a, b) => a.firstAt - b.firstAt)
        : dueOutboxItems(useFriendChatStore.getState().outbox, now);
    for (const item of items.slice(0, OUTBOX_FLUSH_BATCH)) {
      const wake = authenticatedWakes?.get(item.id);
      if (transmittingDmIds.has(item.id) || useFriendChatStore.getState().outbox[item.id] !== item) continue;
      if (wake && !authenticatedWakeIsCurrent(wake)) continue;
      if (dmFromSupersededIdentity(item.body)) {
        // A5 r6 final correction (item 1): kept in the quarantine (inactive, visible to recovery) before it leaves the
        // friend outbox; never transmitted, never only dropped.
        useMeshLinkStore.getState().keepQuarantined({ source: 'friend', reason: 'identity_or_generation_mismatch', atMs: Date.now(), groupId: null, item });
        useFriendChatStore.getState().dequeue(item.id);
        continue;
      }
      if (!findFriend(item.userId)) {
        // Gate M2: only a friends list that loaded from disk proves the friend is gone (C5-P4).
        if (friendsLoaded(now)) useFriendChatStore.getState().dequeue(item.id);
        continue;
      }
      let body = item.body;
      if (!body.from) {
        // Stage 1 H3: queued by a build that stamped `from: ''` (identity not loaded): no phone parses it. The sender id
        // is outer routing metadata (the content is sealed to the friend), so take the signed one now.
        await ensureFriendKeys();
        if (wake && (!authenticatedWakeIsCurrent(wake) || useFriendChatStore.getState().outbox[item.id] !== item)) continue;
        const from = myUserId();
        if (!from) continue;
        body = { ...body, from };
        useFriendChatStore.getState().updateOutbox(item.id, { body });
      }
      // An earlier handoff can hold this batch for seconds. Each retry gets its own cooldown.
      const selectedAt = Math.max(now, Date.now());
      communicationQa('dm_flow',body.id,Math.max(0,item.nextAt-selectedAt),wake ? 4 : force ? 3 : 2);
      p05RetryDueQa(body.id,now,item.nextAt);
      const submitted = useFriendChatStore.getState().outbox[item.id];
      const links = await transmitDm(body, item.tries, linkWake || !!wake);
      if (links > 0) sent++;
      // A verified reset can replace this envelope and make it immediately eligible while the old send is pending.
      const current = useFriendChatStore.getState();
      if (!submitted || current.outbox[item.id] !== submitted) continue;
      const tries = item.tries + 1;
      current.updateOutbox(item.id, { tries, nextAt: selectedAt + outboxRetryDelay(tries) });
      if (links > 0 && !item.hidden) current.setStatus(item.userId, item.id, 'sent');
    }
    if (authenticatedWakes) return sent;
    for (const [userId, ack] of Object.entries(useFriendChatStore.getState().pendingAcks)) {
      if (now > ack.until || !findFriend(userId)) {
        if (now > ack.until || friendsLoaded(now)) useFriendChatStore.getState().setPendingAck(userId, null);
        continue;
      }
      if (ack.replyKey) continue;
      if (!forceSchedules && ack.nextAt > now) continue;
      const tries = (ack.tries ?? 0) + 1;
      useFriendChatStore.getState().setPendingAck(userId, { ...ack, tries, nextAt: now + ackRetryDelay(tries) });
      const res = await transmitAck(userId, ack);
      if (res.mesh) {
        const cur = useFriendChatStore.getState().pendingAcks[userId];
        if (cur) useFriendChatStore.getState().setPendingAck(userId, { ...cur, mesh: (cur.mesh ?? 0) + 1 });
      }
      if (res.ok) sent++;
    }
    const receiptAt = Math.max(now, Date.now());
    let replay: { key: string; row: PendingReceipt; friend: FriendContact } | undefined;
    for (const [key, r] of Object.entries(useFriendChatStore.getState().pendingReceipts)) {
      const friend = findFriend(r.userId);
      if (receiptAt > r.until || !friend) {
        if (receiptAt > r.until || friendsLoaded(receiptAt)) useFriendChatStore.getState().setPendingReceipt(key, null);
        continue;
      }
      // A link wake may advance a receipt but cannot reintroduce the burst.
      if (forceSchedules ? receiptAt - r.lastAt < RECEIPT_FORCE_GAP_MS : r.nextAt > receiptAt) continue;
      if (!replay || r.lastAt < replay.row.lastAt) replay = {key,row:r,friend};
    }
    if (replay && (receiptAt < receiptReplayAt || receiptAt - receiptReplayAt >= RECEIPT_REPLAY_PACE_MS)) {
      const {key,row,friend} = replay;
      receiptReplayAt = receiptAt;
      // Owner decision 2026-12-07: no available link means no successful transmission attempt. Until it is known how
      // this replay ended, only the schedule moves (bounded: the current step's delay). When a transport was tried and
      // no link, courier or bridge took the receipt, `tries` and `lastAt` stay as they were. When a transport took it,
      // or the replay returned before any transport for a receipt-specific reason (scope or key mismatch, no durable
      // copy; review r1 O3), they advance as before so the receipt backs off instead of jumping the replay queue. The
      // receipt stays pending until it is delivered or expires (`until`, 24 h).
      const held = { ...row, nextAt: receiptAt + receiptRetryDelay(row.tries) };
      useFriendChatStore.getState().setPendingReceipt(key, held);
      const outcome = await transmitReceipt(friend, row.id, receiptAt, row.reset === true, true, row.receiveScope, row.atomicLegacyText);
      const reached = outcome === 'reached';
      const current = useFriendChatStore.getState().pendingReceipts[key];
      if (outcome !== 'no_link' && current) {
        const tries = row.tries + 1;
        useFriendChatStore.getState().setPendingReceipt(key, {
          ...current, tries, nextAt: Math.max(current.nextAt, receiptAt + receiptRetryDelay(tries)), lastAt: Math.max(current.lastAt, receiptAt),
        });
      }
      if (reached) sent++;
    }
  } finally {
    flushing = false;
    resumeLinkFlush();
  }
  const acceptance = Number(await privateAcceptance);
  void flushProfileDetails().catch(() => {});
  return sent + acceptance;
}

/**
 * Gate M2 (C5-P4): the friends store is trusted to say "this friend is gone" only after it loaded from disk. When its
 * encrypted read failed at start-up it is empty in memory (and write-protected, see persistStorage); queued texts and
 * owed receipts to its friends are then kept, never deleted, and the read is retried at most every 30 s.
 */
const FRIENDS_RELOAD_MS = 30_000;
let friendsUnloadedSince: number | undefined;
let friendsReloadAt = -Infinity;
function friendsLoaded(now: number): boolean {
  const persist = (useFriendsStore as { persist?: { hasHydrated?: () => boolean; rehydrate?: () => Promise<void> | void } }).persist;
  if (!persist?.hasHydrated || persist.hasHydrated()) {
    friendsUnloadedSince = undefined;
    return true;
  }
  // Not loaded yet: the first start-up read is still running, or it failed. Retry only a read that stays missing.
  friendsUnloadedSince ??= now;
  if (persist.rehydrate && now - friendsUnloadedSince >= FRIENDS_RELOAD_MS &&
      (now < friendsReloadAt || now - friendsReloadAt >= FRIENDS_RELOAD_MS)) {
    friendsReloadAt = now;
    void Promise.resolve(persist.rehydrate()).catch(() => {});
  }
  return false;
}

/**
 * Sealed receipt: proves to the friend that THIS phone (holder of our X25519 key) has the message. Idempotent: it is
 * remembered on disk and repeated (see RECEIPT_DELAYS_MS) until it expires; a duplicate message restarts the schedule.
 */
function canSendScopedReceipt(friend: FriendContact, scope: string): boolean {
  const current = findFriend(friend.userId);
  const mine = myParty();
  const peer = current && friendParty(current);
  return Boolean(current && mine && peer && directFriendKey(current) === directFriendKey(friend) &&
    friendReceiveScope(mine,peer) === scope && friendChatAllowed() &&
    !useFriendsStore.getState().isBlocked(current.userId,current.memberId));
}

async function sendReceipt(friend: FriendContact, id: string, now: number, reset = false, retransmitted = false, receiveScope?: string, intentQueued = false, newText?: string): Promise<void> {
  if (!reset && !id.startsWith(ACK_RECEIPT_PREFIX)) {
    receiveScope ??= useFriendChatStore.getState().receiveScopes[id];
    if (receiveScope && !canSendScopedReceipt(friend,receiveScope)) return;
    const owner = profileIdentity.publicKeyHex();
    let durable = await hasDurableFriendDelivery(id,receiveScope);
    if (!durable && retransmitted && useFriendChatStore.getState().chats[friend.userId]?.some(message =>
      message.id === id && !message.mine && !message.sys) && profileIdentity.publicKeyHex() === owner) {
      // A failed encrypted write leaves a provisional row in memory. Retry its snapshot
      // when the sender retransmits, without showing another row or confirming early.
      useFriendChatStore.setState(state => state);
      durable = await hasDurableFriendDelivery(id,receiveScope);
    }
    if (!durable || profileIdentity.publicKeyHex() !== owner) return;
    const current = findFriend(friend.userId);
    if (!current || directFriendKey(current) !== directFriendKey(friend) ||
        !friendChatAllowed() || useFriendsStore.getState().isBlocked(current.userId,current.memberId) ||
        (receiveScope && !canSendScopedReceipt(current,receiveScope))) return;
    if (newText !== undefined) notifyBackgroundFriendText(friend, newText, owner);
    if (communicationQaEnabled && useFriendChatStore.getState().chats[friend.userId]?.some(message =>
      message.id === id && !message.mine && !message.sys)) communicationQa('dm_persist',id,0);
  }
  const key = reset ? `rs:${id}` : id;
  // A duplicate renews the schedule; the last successful submission (M2) is kept with it.
  const sentAt = useFriendChatStore.getState().pendingReceipts[key]?.sentAt;
  if (!intentQueued) useFriendChatStore.getState().setPendingReceipt(key, { id, userId: friend.userId, ...(reset ? { reset: true } : {}), tries: 0, nextAt: now + receiptRetryDelay(0), until: now + RECEIPT_KEEP_MS, lastAt: now, ...(receiveScope ? {receiveScope} : {}), ...(sentAt ? {sentAt} : {}) });
  await transmitReceipt(friend, id, now, reset, false, receiveScope);
}

/**
 * How a receipt submission ended: 'reached' = handed to a transport (radio links > 0, courier or bridge); 'no_link' = a
 * transport was tried (or threw) and nothing took it; 'skipped' = returned before any transport was tried (scope or key
 * mismatch, no durable copy, the 3 s gap, a duplicate of a running submission).
 */
type ReceiptOutcome = 'reached' | 'no_link' | 'skipped';

async function transmitReceipt(friend: FriendContact, id: string, now: number, reset: boolean, bypassGap: boolean, receiveScope?: string, atomicLegacyText = false): Promise<ReceiptOutcome> {
  // Periodic/forced flushes can see an in-memory receipt before its chat snapshot commits.
  if (receiveScope && !canSendScopedReceipt(friend,receiveScope)) return 'skipped';
  if (receiveScope || atomicLegacyText) {
    const owner = profileIdentity.publicKeyHex();
    if (!await hasDurableFriendDelivery(id,receiveScope) || profileIdentity.publicKeyHex() !== owner) return 'skipped';
    if (receiveScope && !canSendScopedReceipt(friend,receiveScope)) return 'skipped';
  }
  const rk = reset ? `rs:${id}` : id;
  const last = lastReceiptSubmission(rk);
  const withinGap = last > 0 && Math.abs(now - last) < RECEIPT_MIN_GAP_MS;
  if (!reset && communicationQaEnabled) {
    const remainingMs = Math.max(0, Math.min(RECEIPT_MIN_GAP_MS, RECEIPT_MIN_GAP_MS - (now - last)));
    communicationQa('dm_receipt_gap',id,remainingMs,bypassGap ? 2 : withinGap ? 0 : 1);
  }
  if (!bypassGap && withinGap) return 'skipped';
  const running = bypassGap ? undefined : receiptSubmitting.get(rk);
  if (running) {
    // A duplicate while this receipt is being submitted: answered by that submission, or once more if it fails.
    running.again = true;
    return 'skipped';
  }
  if (!reset) communicationQa('dm_flow',id,0,9);
  const attempt = { again: false };
  if (!bypassGap) receiptSubmitting.set(rk, attempt);
  let result: ReceiptOutcome = 'no_link';
  try {
    result = await submitReceipt();
  } catch {
    result = 'no_link'; // a rejected transmission is not a submission (M1)
  } finally {
    if (!bypassGap && receiptSubmitting.get(rk) === attempt) receiptSubmitting.delete(rk);
  }
  if (result === 'reached') noteReceiptSubmitted(rk, now);
  else if (attempt.again) return transmitReceipt(friend, id, Math.max(now, Date.now()), reset, false, receiveScope, atomicLegacyText);
  return result;

  async function submitReceipt(): Promise<ReceiptOutcome> {
    await ensureFriendKeys();
    // Port of RoamMesh 5.1 F6: a delivery is confirmed only once the session state that opened the message is on disk.
    await flushFriendSessions();
    if (receiveScope && !canSendScopedReceipt(friend,receiveScope)) return 'skipped';
    const me = useAppStore.getState().profile;
    const from = myUserId();
    if (!from) return 'skipped'; // Stage 1 H3: never a receipt with `from: ''`
    const s = legacySeal(id, friend);
    if (!s) return 'skipped';
    const body: FriendReceiptBody = { pub: 1, fdr: 1, to: friend.userId, from, fm: me.memberId, id, s, tm: friend.memberId };
    const cs = capField(friend);
    if (cs) body.cs = cs;
    if (reset) body.rs = 1;
    // Courier receipt (never a reset receipt) may cross disconnected segments; the classic route always runs too.
    let courierLinks = 0;
    if (!reset && body.cs && peerCap(friend.userId)?.carry === 1) {
      try { courierLinks = (await p2pMeshController.sendFriendCarry(body))?.links ?? 0; } catch { /* classic route below */ }
    }
    if (!reset) communicationQa('dm_flow',id,0,10);
    const local = await p2pMeshController.sendPublic(body);
    // 1.4.0 / 11.9.0: the receipt also returns through the internet bridge (first send: only if the friend is not nearby).
    const bridged = await bridgeSend(body, friend.userId, bypassGap ? 1 : 0, { radioMiss: !local?.links && !courierLinks });
    return (local?.links ?? 0) > 0 || courierLinks > 0 || bridged ? 'reached' : 'no_link';
  }
}

/** Gate M1/M2: the last time this receipt was handed to a transport, in memory or (after a restart) on its persisted row. */
function lastReceiptSubmission(rk: string): number {
  return Math.max(receiptSentAt.get(rk) ?? 0, useFriendChatStore.getState().pendingReceipts[rk]?.sentAt ?? 0);
}

/**
 * Gate M1 (replaces F-b's noteReceiptReach): the 3 s gap starts only when a receipt was actually handed to a transport.
 * A receipt send that reached no link, returned early or was rejected never left this phone, so the sender's
 * authenticated resend of the same message is answered at once. A receipt that reached a link keeps the 3 s gap, and
 * this phone's own link-wake replay keeps RECEIPT_FORCE_GAP_MS (at most every 15 s per receipt, from `lastAt`).
 * Gate M2: the submission time is persisted on the receipt row (transport submission is a separate state from the
 * recipient's durable copy, `seen`, and from the sender's Delivered, which only the sender records).
 */
function noteReceiptSubmitted(rk: string, at: number): void {
  if ((receiptSentAt.get(rk) ?? 0) <= at) {
    receiptSentAt.delete(rk);
    receiptSentAt.set(rk, at);
  }
  if (receiptSentAt.size > 500) receiptSentAt.delete(receiptSentAt.keys().next().value as string);
  const st = useFriendChatStore.getState();
  const row = st.pendingReceipts[rk];
  if (row && (row.sentAt ?? 0) < at) st.setPendingReceipt(rk, { ...row, sentAt: at });
}

function myAckTargets(now: number): (id: number) => boolean {
  const current = p2pMeshController.getNearbySenderId(now);
  const mine = useFriendChatStore.getState().myReqIds;
  return (id) => id === current || (mine[id] !== undefined && now - mine[id]! <= REQUEST_ANSWER_MS);
}

const seenStamp = new Map<string, number>();
/** Persists "last seen" for the chat list (at most every 30 s per friend). */
function noteFriendSeen(userId: string, now: number): void {
  if (now - (seenStamp.get(userId) ?? 0) < 30_000) return;
  seenStamp.set(userId, now);
  const f = findFriend(userId);
  if (f) useFriendsStore.getState().updateFriendLastSeen(f.userId, now);
}

/**
 * Stage 1 H3: friend frames that arrive while the session store or the identity is still loading (the first seconds
 * after a start) are KEPT and handled once both are loaded. They used to be dropped ("the sender re-sends"), but the
 * sender's back-off is minutes long, and a frame fetched from the internet bridge is not fetched again: the poll cursor
 * has moved past it and its id is marked seen. Bounded, memory only.
 */
const PENDING_FRIEND_FRAMES_MAX = 200;
const pendingFriendFrames: Array<{ raw: unknown; senderId: number; now: number; hops: number; transport?: string }> = [];
let pendingDrain: Promise<void> | null = null;
function keepUntilFriendKeysLoaded(raw: unknown, senderId: number, now: number, hops: number, transport?: string): void {
  if (pendingFriendFrames.length >= PENDING_FRIEND_FRAMES_MAX) pendingFriendFrames.shift();
  pendingFriendFrames.push({ raw, senderId, now, hops, ...(transport ? { transport } : {}) });
  if (pendingDrain) return;
  pendingDrain = ensureFriendKeys()
    .catch(() => undefined)
    .then(() => {
      pendingDrain = null;
      for (const f of pendingFriendFrames.splice(0)) handleFriendBody(f.raw, f.senderId, f.now, f.hops, f.transport, false);
    });
}

/** Public-room hook. Returns true when the body was a friend request/ack/DM/receipt (handled or kept for later). */
const directLinks = new FriendDirectLinks();
function directFriendKey(friend: FriendContact): string {
  return friend.ed25519PublicKeyHex && friend.x25519PublicKey ? friend.ed25519PublicKeyHex + '.' + friend.x25519PublicKey : '';
}

async function processDirectProof(userId: string, token: string, plain?: string, openedWith?: string, refresh: boolean | 'reconnect' = false, nativeOnly = false, recovery?: {binding:string; id?:string}): Promise<void> {
  const binding = await p2pMeshController.getNearbyBinding?.(token);
  attachmentTrace('proof_binding',!!binding);
  if (nativeOnly || recovery) communicationQa('media_proof_step',attachmentQaSession(binding),0,
    !binding ? 1 : plain !== undefined ? 2 : recovery ? 3 : refresh === 'reconnect' ? 4 : 5);
  if (!binding || !friendChatAllowed()) return;
  const friend = findFriend(userId);
  if (!friend || useFriendsStore.getState().isBlocked(userId, friend.memberId)) return;
  const key = directFriendKey(friend), me = myUserId(), route: DirectRoute = {token,binding};
  if (!key || !me || (openedWith !== undefined && key !== openedWith)) return;
  if (recovery && (recovery.binding !== binding || !p2pMeshController.hasLiveNearbyToken(token) ||
      !attachmentBulkAllowed() || !attachmentIdentity(userId))) return;
  const before = plain === undefined ? null : directLinks.verified(userId,key,Date.now());
  const proof: DirectProof | null = plain === undefined
    ? recovery
      ? directLinks.retryPendingProof(me,userId,key,route,() => Crypto.randomUUID(),Date.now())
      : directLinks.begin(me, userId, key, route, () => Crypto.randomUUID(), Date.now(), refresh)
    : directLinks.receive(me, userId, key, route, plain, Date.now());
  if (!proof) {
    const after = directLinks.verified(userId,key,Date.now());
    attachmentTrace('proof_route',!!after?.attachments);
    if (nativeOnly || recovery) communicationQa('media_proof_step',attachmentQaSession(binding),
      directLinks.pendingBinding(userId,key,token,Date.now()) === binding ? 1 : after?.token === token ? 2 : 0,
      plain === undefined ? 6 : after?.token === token ? 7 : 8);
    if (plain !== undefined && after?.token === token && after.binding === binding &&
        (before?.token !== token || before.binding !== binding) && p2pMeshController.hasLiveNearbyToken(token)) {
      wakeAuthenticatedOutbox(userId,me,key,after);
    }
    if (plain !== undefined && after?.attachments && (!before?.attachments || before.token !== after.token) &&
        p2pMeshController.hasLiveNearbyToken(after.token)) communicationQa('media_route_ready',undefined,0,after.attachments);
    if (plain !== undefined && after?.attachments && after.token === token && after.binding === binding) {
      communicationQa('media_proof_ready',attachmentQaSession(binding),0,after.attachments);
      if (!directLinks.pendingBinding(userId,key,route.token,Date.now())) clearProofRecovery(userId,token);
      const offer = directLinks.takeDeferredOffer(userId,key,route,Date.now()) as DeferredAttachmentOffer | undefined;
      if (offer) {
        if (offer.qaFrame) communicationQa('media_offer_wake',offer.qaFrame,0,1);
        await openAttachment(offer.envelope,token,undefined,offer.qaFrame);
      }
    }
    if (nativeOnly && plain === undefined && !recovery && directLinks.pendingBinding(userId,key,token,Date.now()) === binding) {
      // An authenticated seek can find an existing ordinary-chat candidate. Give that
      // challenge the same bounded recovery as a newly started native media challenge.
      scheduleProofRecovery(userId,key,route);
    }
    scheduleNativeAttachments();
    return;
  }
  if (recovery) communicationQa('media_proof_retry',recovery.id,0);
  await sendDirectProof(friend,route,proof,refresh,nativeOnly,Boolean(recovery));
}

async function sendDirectProof(friend: FriendContact, route: DirectRoute, proof: DirectProof,
    refresh: boolean | 'reconnect', nativeOnly: boolean, recovery = false): Promise<void> {
  const {token,binding} = route;
  const userId = friend.userId;
  const key = directFriendKey(friend);
  const me = myUserId();
  attachmentTrace(proof.op === 'probe' ? 'proof_probe' : 'proof_reply');
  const capability = NATIVE_ATTACHMENTS && UmrahP2PBridge.isAvailable() ? (UmrahP2PBridge.supportsNearbyFile?.() ? 2 : 1) : undefined;
  const s = legacySeal(JSON.stringify({...proof, attachments:capability, typedAttachments:capability ? 1 : undefined}), friend);
  if (s?.v !== 2) {
    if (proof.op === 'probe') directLinks.discard(userId,route,proof.nonce);
    return;
  }
  const sent = await p2pMeshController.sendOnNearbyConnection({pub:1, fdl:1, from:me, to:userId,
    fm:useAppStore.getState().profile.memberId, tm:friend.memberId, s}, token, binding, Boolean(nativeOnly && capability));
  if (nativeOnly) communicationQa('media_proof_step',attachmentQaSession(binding),0,
    (proof.op === 'probe' ? 9 : 11) + Number(sent));
  if (proof.op === 'probe') {
    if (!nativeOnly && !sent) directLinks.discard(userId,route,proof.nonce);
    else if (nativeOnly && !recovery && directLinks.pendingBinding(userId,key,token,Date.now()) === binding) {
      scheduleProofRecovery(userId,key,route);
    }
  }
  if (proof.op === 'reply' && capability) await processDirectProof(userId,token,undefined,key,Boolean(refresh),nativeOnly);
}

function handleDirectProof(raw: unknown, token?: string, direct = false): boolean {
  if (!raw || typeof raw !== 'object' || (raw as {fdl?:unknown}).fdl !== 1) return false;
  if (!token || !friendChatAllowed()) return true;
  const b = raw as {pub?:unknown; from?:unknown; to?:unknown; fm?:number; tm?:number; s?:DmSealed};
  if (b.pub !== 1 || b.to !== myUserId() || typeof b.from !== 'string' || b.from.length > 64 ||
      !Number.isInteger(b.fm) || !Number.isInteger(b.tm) || b.s?.v !== 2 || typeof b.s.c !== 'string' ||
      b.s.c.length > 900 || typeof b.s.n !== 'string' || b.s.n.length !== 16 || typeof b.s.m !== 'string' || b.s.m.length !== 24) return true;
  const f = findFriend(b.from);
  if (!f || !directFriendKey(f) || useFriendsStore.getState().isBlocked(f.userId, f.memberId)) return true;
  const opened = legacyOpen(b.s, f, b.fm, b.tm);
  attachmentTrace('proof_open',!!opened);
  if (opened) void processDirectProof(f.userId,token,opened.text,directFriendKey(f),direct,direct).catch(() => {});
  return true;
}

export function handlePrivateFriendBox(raw: unknown, senderId: number, now: number, transport?: string, directToken?: string, reservation?: ControlReservation): boolean {
  if (!rendezvous.isBox(raw)) return false;
  const scoped = typeof reservation === 'object' ? reservation : undefined;
  if (rendezvous.enabled && transport !== 'internet' && friendChatAllowed() &&
      (reservation === true || scoped !== undefined || privateBoxBudget(now) || (typeof reservation === 'function' && reservation()))) {
    void receivePrivateBox(raw,senderId,transport,directToken,friendContinuations.generation(),scoped).catch(() => undefined);
  }
  return true;
}

const lastHeardFlush = new Map<string, number>();
/**
 * Port of RoamMesh 01B: a genuine (opened with that friend's key) DM or receipt from a friend proves they are reachable
 * right now, over any transport including LAN/UDP, which has no native 'connected' event. What waits for them goes out
 * at once instead of after the (up to 5 min) back-off. Event-driven on purpose: with the screen off the periodic outbox
 * tick may not run. Limited to once per 5 s per friend; never called for anonymous presence pings.
 */
export function flushOnFriendHeard(userId: string, now: number = Date.now()): boolean {
  const st = useFriendChatStore.getState();
  const waiting = Object.values(st.outbox).filter((i) => i.userId === userId && i.nextAt > now);
  if (waiting.length === 0) return false;
  if (now - (lastHeardFlush.get(userId) ?? 0) < 5_000) return false;
  lastHeardFlush.set(userId, now);
  if (lastHeardFlush.size > 250) lastHeardFlush.delete(lastHeardFlush.keys().next().value as string);
  for (const i of waiting) st.updateOutbox(i.id, { nextAt: now });
  void flushFriendOutbox(now);
  return true;
}

export function handleNearbyFriendBody(raw: unknown, senderId: number, now: number = Date.now(), hops = 1, transport?: string, ingressToken?: string): boolean {
  if (handleLocalMedia(raw,hops,transport)) return true;
  const directToken = hops === 1 && transport === 'nearby' ? ingressToken : undefined;
  if (hops === 1 && handlePrivateFriendBox(raw, senderId, now, transport, directToken)) return true;
  if (hops !== 1 && rendezvous.isBox(raw)) return true;
  if (handleAttachmentSeek(raw,directToken) || handleDirectProof(raw, directToken)) return true;
  return handleFriendBody(raw, senderId, now, hops, transport, true, directToken);
}

function handleFriendBody(raw: unknown, senderId: number, now: number, hops: number, transport: string | undefined, mayWait: boolean, directToken?: string): boolean {
  const dm = parseFriendDmBody(raw);
  if (mayWait && !friendKeysReady() && (dm || parseFriendReceiptBody(raw) || parseFriendBody(raw))) {
    keepUntilFriendKeysLoaded(raw, senderId, now, hops, transport);
    return true;
  }
  if (dm) {
    if (friendChatAllowed() && handleDm(dm, now, hops, transport)) {
      if (directToken) void processDirectProof(dm.from, directToken).catch(() => {});
      if (hops === 1 && transport !== 'internet') useFriendChatStore.getState().noteNearbyUser(senderId, dm.from, now, directToken);
      useLivePresenceStore.getState().noteFriend(dm.from, now, hops, transport);
      noteFriendSeen(dm.from, now);
      flushOnFriendHeard(findFriendFor(dm.from, dm.fm)?.userId ?? dm.from, now);
    }
    return true;
  }
  const rc = parseFriendReceiptBody(raw);
  if (rc) {
    if (friendChatAllowed() && handleReceipt(rc, now, hops, transport)) {
      if (directToken) void processDirectProof(rc.from, directToken).catch(() => {});
      if (hops === 1 && transport !== 'internet') useFriendChatStore.getState().noteNearbyUser(senderId, rc.from, now, directToken);
      useLivePresenceStore.getState().noteFriend(rc.from, now, hops, transport);
      noteFriendSeen(rc.from, now);
      flushOnFriendHeard(findFriendFor(rc.from, rc.fm)?.userId ?? rc.from, now);
    }
    return true;
  }
  return handleFriendControl(raw, senderId, now, hops, transport, directToken);
}

let budgetUntil = 0;
let budgetFrames = 0;
function privateBoxBudget(now: number): boolean {
  if (now >= budgetUntil || now < budgetUntil - 5000) {
    budgetUntil = now + 5000;
    budgetFrames = 0;
  }
  return ++budgetFrames <= 16;
}

async function receivePrivateBox(box: Parameters<typeof rendezvous.openRequest>[0], senderId: number,
    transport: string | undefined, directToken: string | undefined, generation: number, scoped?: {requestId: string}): Promise<void> {
  const allowed = () => roomAllowed() && useAppStore.persist.hasHydrated() && usePeopleNearbyStore.persist.hasHydrated() &&
    announcesPresence(useAppStore.getState().visibility) && secureStorageStatus().mode === 'encrypted' &&
    useFriendsStore.persist.hasHydrated() && useFriendChatStore.persist.hasHydrated();
  if (box.frBox === 'request' && !allowed()) return;
  const chat = useFriendChatStore.getState();
  if (box.frBox === 'reply' && !Object.values(chat.pendingReqs).some(row => row.retry?.proof.privateBox) &&
      !Object.values(chat.pendingAcks).some(ack => ack.replyKey)) return;
  await ensureFriendKeys();
  if (box.frBox === 'reply') {
    if (!friendChatAllowed() || secureStorageStatus().mode !== 'encrypted') return;
    const body = rendezvous.openReply(box, directKeys.identityPrivate());
    if (scoped &&
        (body?.fr !== 'ack' || body.q !== scoped.requestId || !directToken ||
          friendContinuationAdmission(directToken,Date.now(),scoped).permit?.requestId !== scoped.requestId)) return;
    if (body?.frStored === 1 && body.nearbyProof !== undefined) {
      if (transport === 'nearby') await receiveBoundStoredRequest(body,directToken,generation);
      return;
    }
    if (body && typeof body.frAccepted === 'string' && typeof body.sig === 'string') {
      const local = profileIdentity.publicKeyHex();
      const current = useFriendChatStore.getState();
      const row = Object.entries(current.pendingAcks).find(([, ack]) => ack.replyKey && ack.q === body.frAccepted && ack.until >= Date.now());
      const friend = row && findFriend(row[0]);
      if (local && friend?.ed25519PublicKeyHex &&
          profileIdentity.verifyDetached('smartpath-private-accepted|' + body.frAccepted + '|' + local, body.sig, friend.ed25519PublicKeyHex)) {
        current.setPendingAck(friend.userId, null);
        acceptanceReturnPaths.delete(friend.userId);
        schedulePrivateAcceptances();
      }
      return;
    }
    if (body && (body.fr === 'ack' || body.frStored === 1)) handleFriendControl(body, senderId, Date.now(), 1, transport, directToken, 'reply');
  } else {
    await rendezvous.openRequest(box, profileIdentity.userId() ?? '', allowed, (body, endpoint) => {
      if (body.fr === 'req' && body.binding) handleFriendControl(body, senderId, Date.now(), 1, transport, directToken, endpoint);
    });
  }
}

async function confirmPrivateAcceptance(q: string, friend: FriendContact): Promise<void> {
  if (!friend.ed25519PublicKeyHex || !friend.x25519PublicKey || secureStorageStatus().mode !== 'encrypted') return;
  const savedChat = await secureGetItem(useFriendChatStore.persist.getOptions().name!);
  const savedFriends = await secureGetItem(useFriendsStore.persist.getOptions().name!);
  if (!savedChat || JSON.parse(savedChat).state.pendingReqs[q]?.acceptedUser !== friend.userId ||
      !savedFriends || !JSON.parse(savedFriends).state.friends.some((f: FriendContact) =>
        f.userId === friend.userId && f.ed25519PublicKeyHex === friend.ed25519PublicKeyHex) ||
      !friendChatAllowed() || !findFriend(friend.userId)) return;
  const sig = profileIdentity.signDetached('smartpath-private-accepted|' + q + '|' + friend.ed25519PublicKeyHex);
  const wire = sig && rendezvous.forReply({ frAccepted: q, sig }, friend.x25519PublicKey);
  if (wire) await p2pMeshController.sendPublic(wire, 1);
}

function handleFriendControl(raw: unknown, senderId: number, now: number, hops: number, transport?: string, directToken?: string, opened?: rendezvous.Endpoint | 'reply'): boolean {
  if (handleStoredRequest(raw, now, opened === 'reply')) return true;
  const fb = parseFriendBody(raw);
  if (!fb) return false;

  if (fb.fr === 'req') {
    // Requests come from People nearby: only while this phone is in the public room.
    if (!roomAllowed()) return true;
    if (fb.to !== (typeof opened === 'object' ? opened.nid : p2pMeshController.getNearbySenderId(now))) return true;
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
  if (!friends.canUseIdentity(claims,now)) return true;
  if (friends.isBlocked(claims.userId, claims.memberId) || friends.isSessionBlocked(claims.userId)) return true;

  if (fb.fr === 'req' && parsed.kind === 'friend_req') {
    if (parsed.toUserId !== nearbyTarget(fb.to)) return true;
    const endpoint = typeof opened === 'object' ? opened : undefined;
    if (endpoint && (!isPublicKey(claims.x25519Pk) || parsed.timestamp === undefined ||
        parsed.timestamp !== fb.ts || now < parsed.timestamp - 5000 || now - parsed.timestamp > rendezvous.WINDOW)) return true;
    const binding = (raw as { binding?: unknown }).binding;
    if (consentMeshNearbyAuth && binding === undefined) return true;
    if (binding !== undefined && (hops > 1 || !announcesPresence(useAppStore.getState().visibility) || secureStorageStatus().mode !== 'encrypted' || !useFriendChatStore.persist.hasHydrated() || !useFriendsStore.persist.hasHydrated())) return true;
    const localKey = profileIdentity.publicKeyHex();
    if (binding !== undefined && (!fb.q || !localKey || !proof.verifyRequest(binding, fb.to, fb.q, fb.pkt, claims.ed25519Pk, endpoint))) return true;
    const chat = useFriendChatStore.getState();
    if (binding === undefined && chat.requesterProof[claims.userId] && (chat.requesterQ[claims.userId] === fb.q || now - (chat.requesterAt[claims.userId] ?? 0) < 90000)) return true;
    const duplicate = binding !== undefined && fb.q && chat.requesterQ[claims.userId] === fb.q && !!chat.requesterProof[claims.userId];
    if (!receiveGuard.accept(senderId, now)) return true;
    const existing = findFriend(claims.userId);
    // No silent key replacement: a "friend" whose signing key differs from the one we saved is ignored.
    if (existing && existing.ed25519PublicKeyHex && existing.ed25519PublicKeyHex !== claims.ed25519Pk) return true;
    const approval = binding !== undefined ? proof.endpointSignature('accept-key', fb.q!, localKey!, endpoint) : undefined;
    chat.noteRequester(claims.userId, senderId, fb.to, now, fb.q, approval, endpoint ? claims.x25519Pk : undefined);
    if (!opened && hops === 1 && transport !== 'internet') useFriendChatStore.getState().noteNearbyUser(senderId, claims.userId, now, directToken);
    if (existing) {
      // Already friends (e.g. they reinstalled): answer straight away, and take their current signed name.
      friends.updateFriendName(claims.userId, claims.name);
      refreshFromSignedClaims(claims);
      void sendNearbyFriendAck(claims.userId);
      return true;
    }
    if (!duplicate) friends.receiveIncomingRequest(claims);
    if (binding !== undefined && fb.q) {
      const requestNearbyReceipt = directToken && transport === 'nearby' &&
        (raw as {nearbyReceipt?:unknown}).nearbyReceipt === 1;
      // openRequest wipes its temporary seed on return. Keep a separate copy only while resolving this one route.
      const bound = requestNearbyReceipt && endpoint ? {...endpoint,seed:endpoint.seed.slice()} : undefined;
      const fallbackSig = bound ? undefined : proof.endpointSignature('stored',fb.q,claims.ed25519Pk,endpoint);
      void sendStoredRequest(claims.userId,fb.q,claims.ed25519Pk,fallbackSig,bound,
        endpoint ? claims.x25519Pk : undefined,bound ? directToken : undefined,fb.ts+rendezvous.WINDOW);
    }
    return true;
  }
  if (fb.fr === 'ack' && parsed.kind === 'friend_ack') {
    if (!isMyUserId(parsed.toUserId)) return true;
    // Only an answer to a request WE sent to that anonymous phone (no unsolicited "friend injection"). The ack names
    // the id we addressed (`rid`); older builds don't send it, then the frame's sender id must match.
    const chat = useFriendChatStore.getState();
    if (fb.q) {
      // 1.2.1+: the ack must echo the random id of a request we sent (persisted; survives id rotation and restarts).
      const pending = chat.pendingReqs[fb.q];
      if (!pending || now > pending.expiresAt || !!pending.retry?.proof.privateBox !== (opened === 'reply')) return true;
      if (pending.retry && !proof.endpointVerified(pending.retry.proof.key, 'accept-key', fb.q, claims.ed25519Pk, (raw as { approval?: unknown }).approval)) return true;
      if (pending.acceptedUser) {
        const friend = findFriend(pending.acceptedUser);
        if (opened === 'reply' && friend?.userId === claims.userId && friend.ed25519PublicKeyHex === claims.ed25519Pk) {
          friendContinuations.accepted(fb.q);
          void confirmPrivateAcceptance(fb.q, friend).catch(() => undefined);
        }
        return true;
      }
    } else {
      // Ack from a 1.2.0 phone (no request id): it must come from the very Nearby id we asked.
      if (Object.values(chat.pendingReqs).some(r => r.nid === senderId && r.retry && r.expiresAt >= now)) return true;
      const askedAt = chat.requested[senderId];
      if (!askedAt || now - askedAt > REQUEST_ANSWER_MS) return true;
    }
    const known = findFriend(claims.userId);
    if (known && known.ed25519PublicKeyHex && known.ed25519PublicKeyHex !== claims.ed25519Pk) return true;
    if (known) refreshFromSignedClaims(claims);
    // The signed answer can match a request after rotation. Only the current direct sender may label a Nearby row.
    const pending = fb.q ? chat.pendingReqs[fb.q] : undefined;
    const negotiated = pending?.retry;
    if (fb.q && opened !== 'reply') chat.dropPendingReq(fb.q);
    if (!known) {
      friends.receiveIncomingRequest(claims);
      friends.acceptRequest(claims.userId);
    } else {
      useFriendsStore.getState().updateFriendName(claims.userId, claims.name);
    }
    if (!opened && hops === 1 && transport !== 'internet') useFriendChatStore.getState().noteNearbyUser(senderId, claims.userId, now, directToken);
    const friend = findFriend(claims.userId);
    if (friend) {
      if (negotiated && fb.q) {
        recentlyAcceptedRequest.set(fb.q, now);
        if (recentlyAcceptedRequest.size > 64) recentlyAcceptedRequest.delete(recentlyAcceptedRequest.keys().next().value!);
      }
      seedFriendChat(friend.userId, now);
      // Tell them we have it, so they stop repeating the ack.
      if (opened === 'reply' && fb.q && pending && negotiated) {
        if (pending.nid !== senderId) {
          // The signed acceptance confirms this invitation. It does not bind a new public id.
          const asOf = proof.receiptKeyObservedAt(pending.nid,negotiated.proof.key,now);
          if (asOf !== undefined) usePeopleNearbyStore.getState().retireSample(`m${pending.nid}`,asOf);
        }
        chat.notePendingReq(fb.q, { ...pending, acceptedUser: friend.userId, retry: { ...negotiated, receivedAt: negotiated.receivedAt ?? now } });
        friendContinuations.accepted(fb.q);
        void confirmPrivateAcceptance(fb.q, friend).catch(() => undefined);
      } else {
        void sendReceipt(friend, `${ACK_RECEIPT_PREFIX}${fb.ts}`, now);
      }
      void flushFriendOutbox(now, true);
    }
    return true;
  }
  return true;
}

/** Returns true when the receipt was genuine (sealed by that friend). */
function handleReceipt(rc: FriendReceiptBody, receivedAt: number, hops: number, transport?: string): boolean {
  if (!isMyUserId(rc.to)) return false;
  // 1.3.0: by userId (memberId may have changed; dual-open below). 1.4.0 / 11.9.0: if the other phone stamped a stale
  // userId on the frame, fall back to the member id it claims; the sealed open below still has to succeed with that friend's key.
  const friend = findFriendFor(rc.from, rc.fm);
  if (!friend || useFriendsStore.getState().isBlocked(friend.userId, friend.memberId)) return false;
  const op = legacyOpen(rc.s, friend, rc.fm, rc.tm);
  if (op === null || op.text !== rc.id) return false;
  correctMemberId(friend, op.theirId);
  const now = Date.now();
  handleCapAdvert(friend, rc.cs, rc.fm, rc.tm, false, now);
  if (rc.rs === 1) {
    // They could not open our v3 message (their session is gone): restart and re-send what is still queued.
    const item = useFriendChatStore.getState().outbox[rc.id];
    if (item && item.userId === friend.userId && item.body.r) {
      dropSession(friend.userId);
      resealOutboxFor(friend, now);
      void flushFriendOutbox(now, true);
    }
    return true;
  }
  const st = useFriendChatStore.getState();
  if (rc.id.startsWith(ACK_RECEIPT_PREFIX)) {
    if (!st.pendingAcks[friend.userId]?.replyKey) st.setPendingAck(friend.userId, null);
    return true;
  }
  const item = st.outbox[rc.id];
  if (item && item.userId !== friend.userId) return false;
  // A sealed receipt naming a queued, locally generated message proves current contact with this friend.
  if (item) noteDirectFriendHearing(friend, receivedAt, hops, transport);
  st.confirmDelivery(friend.userId, rc.id);
  if (communicationQaEnabled) {
    communicationQa('dm_receipt',rc.id,0,
      ['nearby','lan_udp','ble','internet','bt_classic','wifi_direct','wifi_aware'].indexOf(transport ?? '')+1);
    if (item) void hasDurableSentReceipt(friend.userId,rc.id).then(ok => {
      if (ok) communicationQa('dm_flow',rc.id,0,11);
    });
  }
  return true;
}

function notifyBackgroundFriendText(friend: FriendContact, text: string, owner: string | null) {
  const mayPost = () => {
    const current = findFriend(friend.userId);
    return AppState.currentState === 'background' && secureStorageStatus().mode === 'encrypted' &&
      !!owner && profileIdentity.publicKeyHex() === owner && !profileIdentity.recoveryState() &&
      !!current && directFriendKey(current) === directFriendKey(friend) &&
      !useFriendsStore.getState().isBlocked(current.userId, current.memberId);
  };
  if (!mayPost()) return;
  void notificationEngine.onIncoming({
    thread: 'f:' + friend.userId, isMine: false, kind: 'text', senderName: friend.displayName, text, mayPost,
  }).catch(() => {});
}

const recoveringFriendText = new Set<string>();

async function applyFriendReceive(friend: FriendContact, dm: FriendDmBody, payload: Extract<Fdm3Payload,{k:'m'}>,
    delivery: ReceiveDelivery, now: number, transport?: string): Promise<void> {
  if (recoveringFriendText.has(delivery.key)) return;
  recoveringFriendText.add(delivery.key);
  const owner = profileIdentity.publicKeyHex();
  const allowed = () => {
    const current = findFriend(friend.userId);
    return !!owner && profileIdentity.publicKeyHex() === owner && !!current &&
      directFriendKey(current) === directFriendKey(friend) && friendChatAllowed() &&
      !useFriendsStore.getState().isBlocked(current.userId,current.memberId);
  };
  try {
    if (!await delivery.durable || !allowed()) return;
    communicationQa('dm_flow',dm.id,0,7);
    const {id} = dm;
    const chat = useFriendChatStore.getState();
    const wasSeen = chat.seen[id] !== undefined;
    const alreadyDurable = wasSeen && await hasDurableFriendDelivery(id,delivery.scope);
    if (!allowed()) return;
    const stored: FriendChatMessage = {
      id, mine:false, text:payload.t.slice(0,FRIEND_DM_MAX_TEXT),
      ts:Math.min(dm.ts,delivery.receivedAt),rxAt:delivery.receivedAt,fs:true, ...(payload.rr === 1 ? {requestsRead:true} : {}),
      ...(payload.re ? {re:{id:payload.re.id,s:payload.re.s.slice(0,FRIEND_REPLY_SNIPPET)}} : {}),
    };
    markArrival(stored,transport);
    if (!alreadyDurable) {
      communicationQa('dm_flow',id,0,8);
      if (!chat.commitJournaledText(friend.userId,stored,{
        id,userId:friend.userId,receiveScope:delivery.scope,tries:0,
        nextAt:now + receiptRetryDelay(0),until:now + RECEIPT_KEEP_MS,lastAt:now,
      })) return;
      if (!wasSeen && communicationQaEnabled) communicationQa('dm_received',id,new TextEncoder().encode(stored.text).length,
        ['nearby','lan_udp','ble','internet','bt_classic','wifi_direct','wifi_aware'].indexOf(transport ?? '')+1);
      if (!await hasDurableFriendDelivery(id,delivery.scope) || !allowed()) return;
      if (!wasSeen) notifyBackgroundFriendText(friend, stored.text, owner);
    }
    finishFriendReceive(delivery.key);
    communicationQa('dm_persist',id,0);
    await transmitReceipt(friend,id,now,false,false,delivery.scope);
  } finally {
    recoveringFriendText.delete(delivery.key);
  }
}

function isJournalableFriendText(text: string): boolean {
  const payload = parseFdm3Payload(text);
  return payload?.k === 'm' && !parseGroupInviteText(payload.t);
}

/** Returns true when the DM was genuine (opened with that friend's key). */
function handleDm(dm: FriendDmBody, now: number, hops: number, transport?: string): boolean {
  if (!isMyUserId(dm.to)) return false;
  const friends = useFriendsStore.getState();
  // 1.3.0: matched by the stable userId (the memberId may have changed after a restore — dual-open below); 1.4.0 / 11.9.0:
  // else by the claimed member id when that is unique (authenticated by opening the message with that friend's key).
  const friend = findFriendFor(dm.from, dm.fm);
  if (!friend || friends.isBlocked(friend.userId, friend.memberId) || friends.isBlocked(friend.userId, dm.fm)) return false;
  if (dm.ts - now > 10 * 60_000 || now - dm.ts > DM_MAX_AGE_MS) return false;
  let payload: Fdm3Payload | null;
  let isV3 = false;
  let receiveDelivery: ReceiveDelivery | undefined;
  let recoveredFromJournal = false;
  if (dm.r) {
    const mine = myParty();
    const peer = friendParty(friend);
    if (!mine || !peer) return false;
    communicationQa('dm_flow',dm.id,0,5);
    const res = openV3(mine,directKeys.identityPrivate(),peer,dm.r,now,{
      id:dm.id,sentAt:dm.ts,keep:isJournalableFriendText,
    });
    if (!res.ok) {
      if (res.deferred) return false;
      if (res.receiptScope) {
        void sendReceipt(friend,dm.id,now,false,true,res.receiptScope);
        return true;
      }
      if (res.replay) {
        // Verbatim re-send of a message we already opened (our receipt was lost): confirm again.
        void sendReceipt(friend, dm.id, now, false, true);
        return true;
      }
      // Cannot open (our session was lost, e.g. reinstall): ask them to restart the session and re-send.
      if (useFriendChatStore.getState().seen[dm.id] === undefined) void sendReceipt(friend, dm.id, now, true);
      return false;
    }
    isV3 = true;
    payload = parseFdm3Payload(res.text);
    receiveDelivery = res.delivery;
    recoveredFromJournal = res.recovered === true;
    communicationQa('dm_flow',dm.id,0,recoveredFromJournal ? 12 : 6);
  } else {
    const op = legacyOpen(dm.s, friend, dm.fm, dm.tm);
    if (op === null) return false;
    correctMemberId(friend, op.theirId);
    payload = { k: 'm', t: op.text };
    if (dm.ns) {
      const name = cleanFriendName(legacyOpen(dm.ns, friend, dm.fm, dm.tm)?.text ?? null);
      if (name) friends.updateFriendName(friend.userId, name);
    }
  }
  handleCapAdvert(friend, dm.cs, dm.fm, dm.tm, isV3, now);
  if (payload?.k === 'call') {
    if (!isV3 || recoveredFromJournal || hops !== 1 || !transport || !LIVE_TRANSPORTS.has(transport) ||
        dm.from !== friend.userId || dm.fm !== friend.memberId || !friendSupportsCalls(friend.userId) ||
        !friendChatAllowed() || privateTransmissionBlocked() || !captureOperationOrigin()) return false;
    noteDirectFriendHearing(friend, now, hops, transport);
    return friendCallChannel.onInvite(friend.userId, friend.memberId, payload, friend.displayName);
  }
  if (payload?.k === 'read') {
    // Only a newly opened, direct ratchet frame for this exact friend can affect their own thread.
    if (!isV3 || recoveredFromJournal || hops !== 1 || dm.from !== friend.userId || dm.fm !== friend.memberId ||
        dm.to !== myUserId() || !friendChatAllowed() || privateTransmissionBlocked() || !captureOperationOrigin() ||
        friends.isBlocked(friend.userId, friend.memberId)) return false;
    const uid = friend.userId;
    const ids = payload.ids;
    useFriendChatStore.setState(state => {
      const rows = state.chats[uid];
      if (!rows) return state;
      const updated = applyPrivateReads(rows, ids);
      return updated === rows ? state : { chats: { ...state.chats, [uid]: updated } };
    });
    return true;
  }
  if (receiveDelivery && payload?.k === 'm') {
    if (payload.n) {
      const name = cleanFriendName(payload.n);
      if (name) friends.updateFriendName(friend.userId,name);
    }
    if (!recoveredFromJournal) noteDirectFriendHearing(friend,now,hops,transport);
    void applyFriendReceive(friend,dm,payload,receiveDelivery,now,transport).catch(() => {});
    return true;
  }
  const st = useFriendChatStore.getState();
  const invite = payload?.k === 'm' ? parseGroupInviteText(payload.t) : null;
  const ordinaryText = payload?.k === 'm' && !invite;
  if (ordinaryText ? st.seen[dm.id] !== undefined : !st.markSeen(dm.id, now)) {
    // Already stored (a re-send because our receipt was lost): just confirm again.
    void sendReceipt(friend, dm.id, now, false, true);
    return true;
  }
  // Only a newly opened ratchet frame proves a direct hearing. Replay handling above can still resend receipts.
  if (isV3 && payload) noteDirectFriendHearing(friend, now, hops, transport);
  // Legacy peers lack a request-specific proof. Private acceptance waits for its signed confirmation.
  const pendingAck = st.pendingAcks[friend.userId];
  if (pendingAck && !pendingAck.replyKey) st.setPendingAck(friend.userId, null);
  if (payload) {
    if ((payload.k === 'm' || payload.k === 'hello') && payload.n) {
      const name = cleanFriendName(payload.n);
      if (name) friends.updateFriendName(friend.userId, name);
    }
    if (payload.k === 'm') {
      const stored: FriendChatMessage = {
        id: dm.id,
        mine: false,
        text: payload.t.slice(0, FRIEND_DM_MAX_TEXT),
        ts: Math.min(dm.ts, now),
        rxAt: now,
        ...(payload.re ? { re: { id: payload.re.id, s: payload.re.s.slice(0, FRIEND_REPLY_SNIPPET) } } : {}),
        ...(isV3 ? { fs: true } : {}),
      };
      markArrival(stored,transport);
      // 1.4.0 / 11.9.0: a verified friend added this phone to a group: join it, show "added by", never the raw link.
      if (invite) {
        const uid = friend.userId;
        void joinGroupFromFriend(invite, now).then((res) => {
          const cs = useFriendChatStore.getState();
          if (res === 'joined') cs.add(uid, { id: dm.id, mine: false, text: invite.name, ts: stored.ts, rxAt: now, sys: 'groupAdded', gid: invite.room });
          else if (res === 'failed') cs.add(uid, stored); // graceful: shows the readable invite
        });
      } else {
        if (!st.addReceivedText(friend.userId, stored, now, {
          id:dm.id, userId:friend.userId, atomicLegacyText:true, tries:0,
          nextAt:now + receiptRetryDelay(0), until:now + RECEIPT_KEEP_MS, lastAt:now,
        })) return false;
        if (communicationQaEnabled) communicationQa('dm_received',stored.id,new TextEncoder().encode(stored.text).length,['nearby','lan_udp','ble','internet','bt_classic','wifi_direct','wifi_aware'].indexOf(transport ?? '')+1);
      }
    } else if (payload.k === 'react' || payload.k === 'edit' || payload.k === 'del') {
      if (payload.k === 'del' && payload.id.startsWith('att:')) {
        const ctx = attachmentIdentity(friend.userId);
        const origin = captureOperationOrigin();
        if (isV3 && ctx && origin?.pk && dm.from === friend.userId && dm.to === myUserId() && dm.fm === friend.memberId) {
          void nativeAttachments.recallIncoming(ctx,payload.id,() => operationOriginCurrent(origin) &&
            !privateTransmissionBlocked() && attachmentIdentity(ctx.peer)?.scope === ctx.scope).catch(() => {});
        }
      } else st.applyControl(friend.userId, payload, false, now);
    }
  }
  void sendReceipt(friend, dm.id, now, false, false, undefined, Boolean(ordinaryText),
    ordinaryText && payload?.k === 'm' ? payload.t.slice(0, FRIEND_DM_MAX_TEXT) : undefined);
  return true;
}

// 1.4.0 / 11.9.0 (t577u): wiring of the internet-bridge route (guarded: tests may mock the controller).
try {
  p2pMeshController.setFriendBridgeSink?.((body, senderId) => {
    // Only sealed private messages and receipts may arrive this way, never requests or acks from strangers.
    if (!parseFriendDmBody(body) && !parseFriendReceiptBody(body)) return;
    handleNearbyFriendBody(body, senderId, Date.now(), 2, 'internet');
  });
  p2pMeshController.setBridgeOnlineListener?.(() => {
    void refreshFriendBridgeTags().then(() => flushFriendOutbox(Date.now(), true, 'bridge'));
  });
} catch { /* controller not available */ }
startFriendBridgeTagSync();

const NATIVE_ATTACHMENTS = nativeAttachmentsEnabled;
function attachmentTrace(stage: string, flag?: boolean): void {
  if (process.env.EXPO_PUBLIC_SMARTPATH_ATTACHMENT_TRACE === '1') console.info('[nearby-attachment]',stage,flag ?? '');
}
type AttachmentEnvelope = { pub: 1; fat: 1; from: string; to: string; fm: number; tm: number; s: DmSealed };

function attachmentIdentity(peer: string): {peer:string;scope:string} | null {
  const friend = findFriend(peer);
  const own = profileIdentity.publicKeyHex();
  const ownX = directKeys.publicKey();
  if (!NATIVE_ATTACHMENTS || !friend || !own || !ownX || !directFriendKey(friend) || !friendChatAllowed() ||
    useFriendsStore.getState().isBlocked(peer,friend.memberId)) return null;
  return {peer, scope:JSON.stringify([own,ownX,directFriendKey(friend)])};
}

function attachmentPath(peer: string): AttachmentContext | null {
  const id = attachmentIdentity(peer), friend = findFriend(peer);
  if (!id || !friend) return null;
  const route = directLinks.verified(peer,directFriendKey(friend),Date.now());
  if (!route?.attachments || !p2pMeshController.hasLiveNearbyToken(route.token)) return null;
  return {...id,path:{...route, ...(route.attachments === 2 && UmrahP2PBridge.supportsNearbyFile?.() ? {files:true} : {})}};
}

// QA-only, no bridge or relay permission. The one-hop outer carrier contains an opaque
// recipient box. Both the handshake and content retain the authenticated friend seal.
const localMedia=new LocalMediaSessions(()=>Crypto.randomUUID());
const localMediaEnabled=process.env.EXPO_PUBLIC_SMARTPATH_ROUTE_QA==='1';
const mediaIngress=new DirectMediaIngressGuard();
const mediaEgress=new DirectMediaIngressGuard();

function localAllowed(owner:AttachmentOwner) {
  return localMediaEnabled && !!owner.scope && attachmentIdentity(owner.peer)?.scope===owner.scope &&
    !!captureOperationOrigin()?.pk && !privateTransmissionBlocked() && friendSessionsLoaded() &&
    !useFriendsStore.getState().isSessionBlocked(owner.peer) && attachmentBulkAllowed() && p2pMeshController.isRunning();
}
const rangeRoutes=new RangeRoutes(()=>Crypto.randomUUID());
const rangeEntry=new DirectMediaIngressGuard();
const rangeExit=new DirectMediaIngressGuard();

function rangeSend(owner:AttachmentOwner, via:Carrier, target:string,
  packet:{challenge:string;echo?:string;message?:AttachmentControl}, ctx?:AttachmentContext) {
  const me=myUserId(),friend=findFriend(owner.peer),origin=captureOperationOrigin();
  const current=()=>!!origin?.pk && operationOriginCurrent(origin) && localAllowed(owner) &&
    myUserId()===me && (!ctx || (localCurrent(ctx) && ctx.path.address===target));
  if (!friend?.x25519PublicKey || !me || !current() || !rangeExit.accept(owner.scope,Date.now()))return Promise.resolve(false);
  if(packet.message && (!ctx || !target))return Promise.resolve(false);
  const message=packet.message && packRange(packet.message);
  const value={...packet,v:'local-media-1',channel:'private-range-v1',from:me,to:owner.peer,via,at:Date.now(),message};
  const s=legacySeal(JSON.stringify(value),friend);
  if(s?.v!==2 || s.c.length>(via==='ble'?8500:89000))return Promise.resolve(false);
  const box=rendezvous.forRange({from:me,s},friend.x25519PublicKey);
  if(!box || !current())return Promise.resolve(false);
  const data=bytesToBase64(new TextEncoder().encode(JSON.stringify(box)));
  return UmrahP2PBridge.sendPrivateRange(via,target,data).then(n=>n>0,()=>false);
}

function probePrivateRanges(owner:AttachmentOwner){
  for(const via of ['lan_udp','ble'] as const){
    if(via==='ble' && (rangeRoutes.route(owner.scope,Date.now(),'lan_udp') || attachmentPath(owner.peer)))continue;
    const p=rangeRoutes.probe(owner.scope,Date.now(),via);
    if(p)void rangeSend(owner,via,'',p).catch(()=>{});
  }
}

export function handlePrivateRange(data:string,via:string,address:string){
  if(!localMediaEnabled || !NATIVE_ATTACHMENTS || (via!=='lan_udp' && via!=='ble') ||
     !address || address.length>64 || typeof data!=='string'||data.length>(via==='ble'?16000:162000) ||
     !friendChatAllowed() || privateTransmissionBlocked() || !attachmentBulkAllowed() ||
     !rangeEntry.accept(via+'|'+address,Date.now()))return;
  try{
    const box:unknown=JSON.parse(new TextDecoder().decode(base64ToBytes(data)));
    const inner=rendezvous.openRange(box,directKeys.identityPrivate());
    if (!inner || typeof inner.from!=='string'||inner.from.length>64)return;
    const friend=findFriend(inner.from),owner=attachmentIdentity(inner.from);
    const sealed=inner.s as DmSealed|undefined;
    if(!owner || !friend || !localAllowed(owner) || sealed?.v!==2 || typeof sealed.n!=='string' ||
       sealed.n.length!==16 || typeof sealed.m!=='string'||sealed.m.length!==24 ||
       typeof sealed.c!=='string'||sealed.c.length>(via==='ble'?8500:89000))return;
    const opened=legacyOpen(sealed,friend);
    if(!opened)return;
    const packet=JSON.parse(opened.text);
    if(packet?.channel!=='private-range-v1'||packet.via!==via)return;
    const accepted=rangeRoutes.open(owner.scope,myUserId(),owner.peer,packet,Date.now(),via,address);
    if(packet.message!==undefined && !accepted?.verified){
      // The friend is sending on a session we no longer hold: ask for a new one now (probe is rate limited).
      const probe=rangeRoutes.probe(owner.scope,Date.now(),via);
      if(probe)void rangeSend(owner,via,'',probe).catch(()=>{});
    }
    if(accepted?.reply)void rangeSend(owner,via,address,accepted.reply).catch(()=>{});
    if(accepted?.reset){
      // Our stale binding was replaced: probe at once so this side is bound again within one round trip.
      const probe=rangeRoutes.probe(owner.scope,Date.now(),via);
      if(probe)void rangeSend(owner,via,'',probe).catch(()=>{});
    }
    if(!accepted?.verified)return;
    const ctx=liveLocalRoute(owner,via);
    if(!ctx?.path.bulk || ctx.path.address!==address || ctx.path.via!==via || !localCurrent(ctx))return;
    if(accepted.message===undefined){scheduleNativeAttachments();return;}
    const msg=unpackRange(accepted.message,via);
    if(msg)void nativeAttachments.receive(ctx,msg).then(()=>scheduleNativeAttachments()).catch(()=>{});
  }catch{ /* Ignore malformed, stale or unavailable private ranges. */ }
}
function liveLocalRoute(owner:AttachmentOwner,via?:Carrier):AttachmentContext|null {
  if(!localAllowed(owner))return null;
  const path=via?rangeRoutes.route(owner.scope,Date.now(),via):localMedia.route(owner.scope,Date.now());
  return path?{peer:owner.peer,scope:owner.scope,path}:null;
}
function transferPath(peer:string,binding?:AttachmentContext):AttachmentContext|null {
  if(binding){
    if(peer!==binding.peer)return null;
    if(!binding.path.local)return attachmentPath(peer);
    if(!binding.path.bulk)return liveLocalRoute(binding);
    const via=binding.path.via;
    return via==='ble'||via==='lan_udp'?liveLocalRoute(binding,via):null;
  }
  const nearby=attachmentPath(peer);
  const owner=attachmentIdentity(peer);
  if(!owner || !localAllowed(owner))return nearby;
  // An admitted native file stream avoids splitting each 48 KiB range across more than a hundred UDP packets.
  // It must already be bound to the verified friend. The receiver can still acknowledge a different live path.
  if(nearby?.path.files)return nearby;
  const lan=rangeRoutes.route(owner.scope,Date.now(),'lan_udp');
  if(lan)return {...owner,path:lan};
  if(nearby)return nearby;
  const path=rangeRoutes.route(owner.scope,Date.now(),'ble') ?? localMedia.route(owner.scope,Date.now());
  return path ? {...owner,path} : null;
}
function localCurrent(ctx:AttachmentContext) {
  const path=transferPath(ctx.peer,ctx);
  return !!ctx.path.local && !!path?.path.local && path.scope===ctx.scope &&
    path.path.token===ctx.path.token && path.path.binding===ctx.path.binding &&
    path.path.via===ctx.path.via && path.path.address===ctx.path.address && path.path.bulk===ctx.path.bulk;
}
async function localSend(owner:AttachmentOwner,packet:{challenge:string;echo?:string;message?:AttachmentControl},ctx?:AttachmentContext) {
  const me=myUserId(),friend=findFriend(owner.peer),origin=captureOperationOrigin();
  const allowed=()=>!!origin?.pk && operationOriginCurrent(origin) && localAllowed(owner) &&
    myUserId()===me && (!ctx || localCurrent(ctx));
  if (!friend?.x25519PublicKey || !me || !allowed() || !mediaEgress.accept(owner.scope,Date.now())) return false;
  const s=legacySeal(JSON.stringify({v:'local-media-1',from:me,to:owner.peer,at:Date.now(),...packet}),friend);
  if(s?.v!==2 || s.c.length>8200)return false;
  const box=rendezvous.forMedia({from:me,s},friend.x25519PublicKey);
  if(!box || !rendezvous.isMediaBox(box) || !allowed())return false;
  const sent=await p2pMeshController.sendPublic({pub:1,localMedia:1,box},1,allowed);
  return (sent?.links??0)>0;
}
function probeLocal(owner:AttachmentOwner) {
  if(!localAllowed(owner))return;
  probePrivateRanges(owner);
  if (attachmentPath(owner.peer) || rangeRoutes.route(owner.scope,Date.now(),'lan_udp'))return;
  const p=localMedia.probe(owner.scope,Date.now());
  if (p) void localSend(owner,p).catch(()=>{});
}
function handleLocalMedia(raw:unknown,hops:number,via?:string) {
  const body=raw as {pub?:number;localMedia?:number;box?:unknown}|null;
  if(body?.localMedia!==1)return false;
  if(!localMediaEnabled || !NATIVE_ATTACHMENTS || body.pub!==1 || hops!==1 || !via ||
     !['nearby','lan_udp','ble','bt_classic','wifi_direct','wifi_aware'].includes(via) ||
     !friendChatAllowed() || privateTransmissionBlocked() || !attachmentBulkAllowed() || !rendezvous.isMediaBox(body.box) ||
     body.box.frBox!=='media' || !mediaIngress.accept(via,Date.now()))return true;
  try {
    const inner=rendezvous.openMedia(body.box,directKeys.identityPrivate());
    if (!inner || typeof inner.from!=='string' || inner.from.length>64) return true;
    const friend=findFriend(inner.from),owner=attachmentIdentity(inner.from);
    const sealed=inner.s as DmSealed|undefined;
    if(!owner || !friend || !localAllowed(owner) || sealed?.v!==2 ||
       typeof sealed.n!=='string' || sealed.n.length!==16 || typeof sealed.m!=='string' || sealed.m.length!==24 ||
       typeof sealed.c!=='string' || sealed.c.length>8200)return true;
    const opened=legacyOpen(sealed,friend);
    if(!opened)return true;
    const result=localMedia.open(owner.scope,myUserId(),owner.peer,JSON.parse(opened.text),Date.now(),via);
    if(result?.reply)void localSend(owner,result.reply).catch(()=>{});
    if(result?.verified) {
      const ctx=liveLocalRoute(owner);
      if(ctx?.path.local && !ctx.path.bulk && result.message!==undefined) {
        const msg=result.message as {k?:string}|null;
        if (msg?.k==='flow' || msg?.k==='offer' || msg?.k==='progress' || msg?.k==='data') {
          void nativeAttachments.receive(ctx,msg).then(()=>scheduleNativeAttachments()).catch(()=>{});
        }
      } else scheduleNativeAttachments();
    }
  } catch { /* Reject malformed or unavailable sessions without changing friend state. */ }
  return true;
}


async function currentAttachmentPath(ctx: AttachmentContext): Promise<boolean> {
  if (ctx.path.local) return localCurrent(ctx);
  const path = attachmentPath(ctx.peer);
  if (!path || path.scope !== ctx.scope || path.path.token !== ctx.path.token ||
      path.path.binding !== ctx.path.binding || !attachmentBulkAllowed()) return false;
  const native = await p2pMeshController.getNearbyBinding(ctx.path.token);
  if (native !== ctx.path.binding) {
    // A disconnect event can be missing or delayed during app restart.
    // Retire only this proof so the pending queue can solicit a replacement.
    directLinks.invalidate(ctx.path.token);
    return false;
  }
  const latest = attachmentPath(ctx.peer);
  return latest?.scope === ctx.scope && latest.path.token === ctx.path.token &&
    latest.path.binding === ctx.path.binding && attachmentBulkAllowed();
}

function sealAttachment(ctx: AttachmentContext, message: AttachmentControl): AttachmentEnvelope | null {
  const friend = findFriend(ctx.peer), me = myUserId();
  if (!friend || !me || attachmentIdentity(ctx.peer)?.scope !== ctx.scope) return null;
  const s = legacySeal(JSON.stringify({from:me, to:ctx.peer, binding:ctx.path.binding, message}),friend);
  return s?.v === 2 ? {pub:1,fat:1,from:me,to:ctx.peer,fm:useAppStore.getState().profile.memberId,tm:friend.memberId,s} : null;
}

type DeferredAttachmentOffer = { envelope: AttachmentEnvelope; qaFrame?: string };
const proofWakes = new Map<string,{ peer:string; timer:ReturnType<typeof setTimeout> }>();

function clearProofRecovery(peer: string | undefined, token: string): void {
  const pending = proofWakes.get(token);
  if (!pending || (peer !== undefined && pending.peer !== peer)) return;
  clearTimeout(pending.timer);
  proofWakes.delete(token);
}

function scheduleProofRecovery(peer: string, key: string, route: DirectRoute, id?: string): void {
  if (proofWakes.has(route.token) || proofWakes.size >= 64) return;
  const timer = setTimeout(() => {
    proofWakes.delete(route.token);
    void processDirectProof(peer,route.token,undefined,key,false,true,{binding:route.binding,id}).catch(() => {});
  },1_200);
  proofWakes.set(route.token,{peer,timer});
}

async function openAttachment(raw: unknown, token: string, payload?: string, qaFrame?: string): Promise<void> {
  const note = (reason: number, readiness = 0) => {
    if (qaFrame) communicationQa('media_offer_gate',qaFrame,readiness,reason);
  };
  if (!raw || typeof raw !== 'object') return note(1);
  const b = raw as Partial<AttachmentEnvelope>;
  if (b.pub !== 1 || b.fat !== 1 || b.to !== myUserId() || typeof b.from !== 'string' || b.from.length > 64 ||
    !Number.isInteger(b.fm) || !Number.isInteger(b.tm) || b.s?.v !== 2 || typeof b.s.n !== 'string' || b.s.n.length !== 16 ||
    typeof b.s.m !== 'string' || b.s.m.length !== 24 || typeof b.s.c !== 'string' || b.s.c.length > (payload ? 245_000 : 8_000)) return note(1);
  const friend = findFriend(b.from);
  if (!friend) return note(2);
  const key = directFriendKey(friend);
  const owner = attachmentIdentity(friend.userId);
  if (!owner) return note(13);
  if (!attachmentBulkAllowed()) return note(12);
  let ctx = attachmentPath(friend.userId);
  let binding: string | null = null;
  if (ctx?.path.token === token && await currentAttachmentPath(ctx)) {
    binding = ctx.path.binding;
  } else {
    ctx = null;
    if (payload || b.s.c.length > 1800) return note(15);
    if (!p2pMeshController.hasLiveNearbyToken(token)) return note(14);
    binding = await p2pMeshController.getNearbyBinding(token);
    if (!binding || attachmentIdentity(friend.userId)?.scope !== owner.scope ||
        !attachmentBulkAllowed() || !p2pMeshController.hasLiveNearbyToken(token)) return note(4);
    // Proof can complete while the native binding lookup is in flight.
    const verified = attachmentPath(friend.userId);
    if (verified?.path.token === token && verified.path.binding === binding) ctx = verified;
  }

  const readiness = ctx ? 2 : directLinks.pendingBinding(friend.userId,key,token,Date.now()) === binding ? 1 : 0;
  const opened = legacyOpen(b.s,friend,b.fm,b.tm);
  if (!opened) return note(5,readiness);
  let inner;
  try { inner = JSON.parse(opened.text); }
  catch { return note(6,readiness); }
  if (inner?.binding !== binding || inner.from !== friend.userId || inner.to !== myUserId()) return note(6,readiness);
  if (!ctx) {
    // A small, authenticated offer may start or join a challenge on this exact native binding.
    // The offer is memory-only. Proof completion must reopen it before any journal admission.
    if (!isAttachmentOffer(inner.message)) return note(7,readiness);
    const route = {token,binding};
    const now = Date.now();
    const proof = readiness === 0
      ? directLinks.begin(myUserId(),friend.userId,key,route,() => Crypto.randomUUID(),now)
      : null;
    const result = directLinks.deferOffer(friend.userId,key,route,{envelope:b,qaFrame},now);
    if (result === 'occupied') return note(16,1);
    if (result !== 'stored') return note(9,readiness);
    note(proof ? 17 : 8,1);
    communicationQa('media_offer_deferred',inner.message.id,0);
    scheduleProofRecovery(friend.userId,key,route,inner.message.id);
    if (proof) await sendDirectProof(friend,route,proof,false,true);
    return;
  }

  if (inner.message?.k === 'offer') note(10,2);
  await nativeAttachments.receive(ctx,inner.message,payload,
    qaFrame && inner.message?.k === 'offer' ? reason => communicationQa('media_offer_decision',qaFrame,2,reason) : undefined);
  scheduleNativeAttachments();
}

// The public wrapper carries only an anonymous encrypted box. The inner seek is
// additionally authenticated by the existing friend's pair key.
const seenAttachmentSeeks = new Map<string,number>();
function handleAttachmentSeek(raw: unknown, token?: string): boolean {
  if (!raw || typeof raw !== 'object' || (raw as {fatSeek?:unknown}).fatSeek !== 1) return false;
  if (!NATIVE_ATTACHMENTS || !token || !friendChatAllowed()) return true;
  attachmentTrace('seek_rx');
  communicationQa('media_seek_step',undefined,0,1);
  const box = (raw as {box?:unknown}).box;
  if ((!rendezvous.isMediaBox(box) && (!rendezvous.isBox(box) || box.frBox !== 'reply')) || box.s.c.length > 1200) return true;
  const now = Date.now();
  for (const [key,until] of seenAttachmentSeeks) if (now > until) seenAttachmentSeeks.delete(key);
  if (seenAttachmentSeeks.has(box.epk) || seenAttachmentSeeks.size >= 48) return true;
  const inner = box.frBox==='media' ? rendezvous.openMedia(box,directKeys.identityPrivate()) : rendezvous.openReply(box,directKeys.identityPrivate());
  attachmentTrace('seek_box_open',!!inner);
  if (!inner || typeof inner.from !== 'string' || inner.from.length > 64 || !Number.isInteger(inner.fm) || !Number.isInteger(inner.tm)) return true;
  const friend = findFriend(inner.from);
  const sealed = inner.s as DmSealed | undefined;
  if (!friend || !attachmentIdentity(friend.userId) || sealed?.v !== 2 || typeof sealed.c !== 'string' || sealed.c.length > 500 ||
      typeof sealed.n !== 'string' || sealed.n.length !== 16 || typeof sealed.m !== 'string' || sealed.m.length !== 24) return true;
  const opened = legacyOpen(sealed,friend,inner.fm as number,inner.tm as number);
  attachmentTrace('seek_friend_open',!!opened);
  if (!opened) return true;
  try {
    const m = JSON.parse(opened.text);
    if (m?.protocol === 'smartpath-attachment-seek-v1' && m.from === friend.userId && m.to === myUserId() &&
      Number.isSafeInteger(m.at) && Math.abs(now - m.at) < 15_000) {
      const key = directFriendKey(friend);
      // The current seek format binds the opaque friend box to the actual native session. Legacy
      // boxes still get a candidate challenge, but only a matched live proof may replace a route.
      void (async () => {
        if (m.binding !== undefined && await p2pMeshController.getNearbyBinding(token) !== m.binding) return;
        if (seenAttachmentSeeks.has(box.epk) || seenAttachmentSeeks.size >= 48) return;
        seenAttachmentSeeks.set(box.epk,now+30_000);
        attachmentTrace('seek_verified');
        communicationQa('media_seek_step',attachmentQaSession(m.binding),0,2);
        await processDirectProof(friend.userId, token, undefined, key, m.binding === undefined ? false : 'reconnect', m.binding !== undefined);
      })().catch(() => {});
    }
  } catch { /* Invalid seek. */ }
  return true;
}

function relayEgressFriend(key: string): FriendContact | undefined {
  const friend = findFriend(deriveUserIdFromPublicKeyHex(key));
  return friend?.ed25519PublicKeyHex === key && isFriendVerified(friend) &&
    !useFriendsStore.getState().isSessionBlocked(friend.userId) && attachmentIdentity(friend.userId) ? friend : undefined;
}

export function verifiedRelayEgress(key: string): DirectRoute | null {
  const friend = relayEgressFriend(key);
  if (!friend) return null;
  const path = directLinks.verified(friend.userId, directFriendKey(friend), Date.now());
  return path && p2pMeshController.hasLiveNearbyToken(path.token) ? path : null;
}

export async function seekRelayEgress(key: string, stillAllowed: () => boolean): Promise<boolean> {
  const friend = relayEgressFriend(key);
  const scope = friend && attachmentIdentity(friend.userId)?.scope;
  return friend && scope && stillAllowed()
    ? seekAttachmentRoute(friend.userId, scope, undefined, false, () => !!relayEgressFriend(key) && stillAllowed())
    : false;
}

async function seekAttachmentRoute(peer: string, scope: string, target?: string, revalidate = false,
    stillAllowed?: () => boolean): Promise<boolean> {
  const friend = findFriend(peer), me = myUserId();
  const peerKey = friend?.x25519PublicKey;
  if (!friend || !peerKey || !me || !attachmentBulkAllowed() || attachmentIdentity(peer)?.scope !== scope) return false;
  const live = attachmentPath(peer);
  if (!stillAllowed && !target && live && await p2pMeshController.getNearbyBinding(live.path.token) === live.path.binding) {
    await processDirectProof(peer,live.path.token,undefined,directFriendKey(friend),revalidate ? 'reconnect' : true);
    return true;
  }
  return p2pMeshController.sendNearbyAttachmentSeek(binding => {
    if (attachmentIdentity(peer)?.scope !== scope || !attachmentBulkAllowed()) return null;
    const s = legacySeal(JSON.stringify({protocol:'smartpath-attachment-seek-v1',from:me,to:peer,at:Date.now(),binding}),friend);
    if (s?.v !== 2) return null;
    const wrap = rendezvous.enabled ? rendezvous.forReply : rendezvous.forMedia;
    const box = wrap({from:me,fm:useAppStore.getState().profile.memberId,tm:friend.memberId,s},peerKey);
    attachmentTrace('seek_box_created',!!box);
    communicationQa('media_seek_step',attachmentQaSession(binding),0,3);
    return box ? {pub:1,fatSeek:1,box} : null;
  },target,stillAllowed);
}

const expectedFiles = new Map<string, AttachmentContext>();
let qaStagedFile: {payload: string; id: string; length: number} | undefined;
const nativeAttachments = new DirectAttachments({
  manualFiles:true,
  failedPath:ctx=>{
    if(ctx.path.bulk && (ctx.path.via==='lan_udp'||ctx.path.via==='ble'))
      rangeRoutes.failed(ctx.scope,Date.now(),ctx.path.via);
  },
  get:secureGetEncryptedItem,
  set:secureSetEncryptedItem,
  remove:secureRemoveItem,
  now:Date.now,
  clearedAt:peer => useFriendChatStore.getState().mediaClearedAt[peer] ?? -1,
  path:transferPath,
  lanPath:owner=>liveLocalRoute(owner,'lan_udp'),
  seek:(peer,scope,revalidate) => {
    probeLocal({peer,scope});
    return seekAttachmentRoute(peer,scope,undefined,revalidate);
  },
  wakeAt:scheduleNativeAttachments,
  allowed:ctx => attachmentIdentity(ctx.peer)?.scope === ctx.scope && attachmentBulkAllowed(),
  // QA18: ranges kept in flight. Local carriers share a 128-frame/min budget with route probes,
  // so the non-bulk local fallback keeps a narrow window; Nearby and verified LAN bulk use 4.
  window:ctx => ctx.path.local && !ctx.path.bulk ? 2 : 4,
  async send(ctx,message) {
    if (!(await currentAttachmentPath(ctx))) return false;
    if (ctx.path.local) {
      if (message.k==='file' || message.k==='ready') return false;
      if(ctx.path.bulk) {
        if(!ctx.path.address || (ctx.path.via!=='lan_udp' && ctx.path.via!=='ble'))return false;
        return rangeSend(ctx,ctx.path.via,ctx.path.address,{challenge:ctx.path.token.slice(6),echo:ctx.path.binding,message},ctx);
      }
      return localSend(ctx,{challenge:ctx.path.token.slice(6),echo:ctx.path.binding,message},ctx);
    }
    const sealed = sealAttachment(ctx,message);
    if (!sealed) return false;
    const accepted = await p2pMeshController.sendOnNearbyConnection(sealed,ctx.path.token,ctx.path.binding,true,undefined,undefined,communicationQaEnabled ? message.id : undefined,message.k === 'offer');
    if (communicationQaEnabled) {
      const phase = ['offer','data','file','ready','progress'].indexOf(message.k)+1;
      communicationQa('media_frame',message.id,new TextEncoder().encode(JSON.stringify(sealed)).length,phase*2+Number(accepted));
    }
    return accepted;
  },
  async stage(ctx,message) {
    if (!ctx.path.files || !(await currentAttachmentPath(ctx))) return null;
    const sealed = sealAttachment(ctx,message);
    if (!sealed) return null;
    const data = new TextEncoder().encode(JSON.stringify(sealed));
    const payload = await UmrahP2PBridge.stageNearbyFile(ctx.path.token,ctx.path.binding,bytesToBase64(data));
    if (communicationQaEnabled && payload) {
      qaStagedFile = {payload,id:message.id,length:data.length};
      communicationQa('media_file',message.id,data.length);
    }
    return payload ? {payload,length:data.length} : null;
  },
  async expect(ctx,payload,length) {
    if (!(await currentAttachmentPath(ctx))) return false;
    const accepted = await UmrahP2PBridge.expectNearbyFile(ctx.path.token,ctx.path.binding,payload,length);
    if (accepted) {
      expectedFiles.clear();
      expectedFiles.set(payload,ctx);
    }
    return accepted;
  },
  async submit(ctx,payload) {
    const accepted = await currentAttachmentPath(ctx) && await UmrahP2PBridge.submitNearbyFile(ctx.path.token,ctx.path.binding,payload);
    if (qaStagedFile?.payload === payload) communicationQa('media_file_submit',qaStagedFile.id,qaStagedFile.length,Number(accepted));
    return accepted;
  },
  cancel(ctx,payload) {
    if (qaStagedFile?.payload === payload) qaStagedFile = undefined;
    const expected = expectedFiles.get(payload);
    if (expected?.path.token === ctx.path.token) expectedFiles.delete(payload);
    return UmrahP2PBridge.cancelNearbyFile(ctx.path.token,ctx.path.binding,payload);
  },
});

let listeningForAttachments = false;
export function attachNativeAttachmentEvents(): void {
  if (!NATIVE_ATTACHMENTS || listeningForAttachments || !UmrahP2PBridge.supportsNearbyFile?.()) return;
  listeningForAttachments = true;
  UmrahP2PBridge.addNearbyFileListener(event => {
    const ctx = expectedFiles.get(event.payloadId);
    if (!ctx || ctx.path.token !== event.token || ctx.path.binding !== event.binding) return;
    expectedFiles.delete(event.payloadId);
    void (async () => {
      if (!(await currentAttachmentPath(ctx))) return;
      const bytes = await UmrahP2PBridge.consumeNearbyFile(event.token,event.binding,event.payloadId);
      if (!bytes) return;
      const raw = JSON.parse(new TextDecoder().decode(base64ToBytes(bytes)));
      await openAttachment(raw,event.token,event.payloadId);
    })().catch(() => {});
  });
}

type ProfileEnvelope = { pub:1; pfv:1; from:string; to:string; fm:number; tm:number; s:DmSealed };

function profileSyncPath(peer: string) {
  const friend=findFriend(peer), me=myUserId(), owner=profileIdentity.publicKeyHex();
  if (!friend || !owner || !me || !friendChatAllowed() ||
      useFriendsStore.getState().isBlocked(peer,friend.memberId)) return null;
  const key=directFriendKey(friend);
  const route=key ? directLinks.verified(peer,key,Date.now()) : null;
  return route && p2pMeshController.hasLiveNearbyToken(route.token)
    ? {owner,me,friend,key,route} : null;
}

async function sendProfileUpdate(path: NonNullable<ReturnType<typeof profileSyncPath>>, packet: PrivateProfilePacket): Promise<void> {
  const {owner,me,friend,route}=path;
  const recipient=friend.ed25519PublicKeyHex.toLowerCase();
  const s=legacySeal(sealableProfileBody(owner,recipient,route.binding,packet),friend);
  if (!s || s.v!==2) return;
  const envelope:ProfileEnvelope={pub:1,pfv:1,from:me,to:friend.userId,fm:useAppStore.getState().profile.memberId,tm:friend.memberId,s};
  const stillAuthorized=()=>{
    const current=profileSyncPath(friend.userId);
    if (!current || current.owner!==owner || current.key!==path.key ||
        current.route.token!==route.token || current.route.binding!==route.binding) return false;
    const profile=cachedPrivateProfile(owner);
    if (!profile || privateProfileWritePending(owner)) return false;
    return packet.kind==='receipt' ? profile.received[recipient]?.version===packet.version
      : pendingProfileSnapshot(profile,recipient)?.version===packet.snapshot.version;
  };
  await p2pMeshController.sendOnNearbyConnection(envelope,route.token,route.binding,true,undefined,stillAuthorized);
}

let flushingProfileDetails=false;
let profileDetailsNext=0;
let profileDetailsCursor=0;
async function flushProfileDetails(): Promise<void> {
  const owner=profileIdentity.publicKeyHex();
  const now=Date.now();
  if (!owner || !friendChatAllowed() || flushingProfileDetails || now<profileDetailsNext ||
      !p2pMeshController.hasNearbyAttachmentCandidate()) return;
  profileDetailsNext=now+15_000;
  flushingProfileDetails=true;
  try {
    const state=await transactPrivateProfile(owner);
    const peers=useFriendsStore.getState().friends.filter(f=>state.delivery[f.ed25519PublicKeyHex?.toLowerCase()]);
    const start=profileDetailsCursor % (peers.length || 1);
    for (const friend of [...peers.slice(start),...peers.slice(0,start)]) {
      profileDetailsCursor++;
      const path=profileSyncPath(friend.userId);
      const current=cachedPrivateProfile(owner);
      if (!path || path.owner!==owner || !current) continue;
      const snapshot=pendingProfileSnapshot(current,path.friend.ed25519PublicKeyHex.toLowerCase());
      if (!snapshot) continue;
      await sendProfileUpdate(path,{kind:'update',snapshot});
      break;
    }
  } finally { flushingProfileDetails=false; }
}

function handlePrivateProfileUpdate(raw: unknown, token: string): boolean {
  if (!raw || typeof raw!=='object' || (raw as {pfv?:unknown}).pfv!==1) return false;
  const b=raw as Partial<ProfileEnvelope>;
  if (b.pub!==1 || b.to!==myUserId() || typeof b.from!=='string' || b.from.length>64 ||
      !Number.isInteger(b.fm) || !Number.isInteger(b.tm) || b.s?.v!==2 ||
      typeof b.s.c!=='string' || b.s.c.length>2700 || b.s.n?.length!==16 || b.s.m?.length!==24) return true;
  const path=profileSyncPath(b.from);
  if (!path || path.route.token!==token) return true;
  const peer=path.friend.ed25519PublicKeyHex.toLowerCase();
  const clear=legacyOpen(b.s,path.friend,b.fm,b.tm);
  const packet=clear && openProfileBody(clear.text,peer,path.owner,path.route.binding);
  if (!packet) return true;
  const apply=async () => {
    if (await p2pMeshController.getNearbyBinding(token)!==path.route.binding) return;
    const live=()=> {
      const current=profileSyncPath(path.friend.userId);
      return current?.owner===path.owner && current.key===path.key && current.route.token===token &&
        current.route.binding===path.route.binding;
    };
    const state=await transactPrivateProfile(path.owner,current=>{
      if (!live()) return current;
      return packet.kind==='update' ? receiveProfileSnapshot(current,peer,packet.snapshot)
        : applyProfileReceipt(current,peer,packet.version);
    });
    if (packet.kind==='update' && state.received[peer]?.version===packet.snapshot.version && live()) {
      await sendProfileUpdate(path,{kind:'receipt',version:packet.snapshot.version});
    }
  };
  void apply().catch(() => {});
  return true;
}

export function handleNativeAttachmentBody(raw: unknown, token: string, qaFrame?: string): boolean {
  if (handlePrivateProfileUpdate(raw,token)) return true;
  if (NATIVE_ATTACHMENTS && handleDirectProof(raw,token,true)) return true;
  if (handleAttachmentSeek(raw,token)) return true;
  if (!raw || typeof raw !== 'object' || (raw as {fat?:unknown}).fat !== 1) return false;
  if (NATIVE_ATTACHMENTS) void openAttachment(raw,token,undefined,qaFrame).catch(() => {
    if (qaFrame) communicationQa('media_offer_gate',qaFrame,0,11);
  });
  return true;
}

let nativeAttachmentTick: ReturnType<typeof setTimeout> | undefined;
let nativeAttachmentWake = Infinity;
function scheduleNativeAttachments(at = Date.now()): void {
  if (!NATIVE_ATTACHMENTS || !UmrahP2PBridge.isAvailable() || at >= nativeAttachmentWake) return;
  clearTimeout(nativeAttachmentTick);
  nativeAttachmentWake = at;
  // Keep just the earliest local wake. Every tick still checks the active path and admission.
  nativeAttachmentTick = setTimeout(() => {
    nativeAttachmentTick = undefined;
    nativeAttachmentWake = Infinity;
    void nativeAttachments.tick().catch(() => {});
  },Math.max(0,at - Date.now()));
}

const reconnectTokens = new Set<string>();
let reconnectWake: ReturnType<typeof setTimeout> | undefined;
let reconnectCursor = 0;

function armAttachmentReconnect(): void {
  if (reconnectWake !== undefined || !reconnectTokens.size) return;
  reconnectWake = setTimeout(() => {
    const token = reconnectTokens.values().next().value;
    if (!token) { reconnectWake = undefined; return; }
    reconnectTokens.delete(token);
    void (async () => {
      if (!p2pMeshController.hasLiveNearbyToken(token) || !attachmentBulkAllowed()) return;
      const peers = await nativeAttachments.reconnectCandidates();
      const start = reconnectCursor % (peers.length || 1);
      const selected = [...peers.slice(start),...peers.slice(0,start)].slice(0,4);
      reconnectCursor += selected.length;
      for (const peer of selected) {
        if (!p2pMeshController.hasLiveNearbyToken(token)) break;
        await seekAttachmentRoute(peer.peer,peer.scope,token);
      }
    })().catch(() => {}).finally(() => {
      reconnectWake = undefined;
      armAttachmentReconnect();
    });
  },1_000);
}

export function noteNativeAttachmentLink(token: string, connected: boolean): void {
  if (!connected) {
    directLinks.invalidate(token);
    clearProofRecovery(undefined,token);
    reconnectTokens.delete(token);
    for (const [id,ctx] of expectedFiles) if (ctx.path.token === token) expectedFiles.delete(id);
    scheduleNativeAttachments();
    return;
  }
  if (!NATIVE_ATTACHMENTS || !UmrahP2PBridge.isAvailable() || reconnectTokens.size >= 4) return;
  reconnectTokens.add(token);
  const wanted = attachmentWarmIntent;
  if (wanted && Date.now() - wanted.at < 1_500 &&
      attachmentIdentity(wanted.peer)?.scope === wanted.scope) {
    warmAttachmentOnLink(wanted.peer,wanted.scope,token);
  }
  armAttachmentReconnect();
}

const warmedAttachments = new Map<string,number>();
let lastAttachmentWarm = -Infinity;
let warmingAttachment = false;

let attachmentWarmIntent: (AttachmentOwner & {at: number}) | undefined;

export function warmNativeAttachmentRoute(peer: string): void {
  const identity = attachmentIdentity(peer);
  if (!identity || AppState.currentState !== 'active') return;
  probeLocal(identity);
  attachmentWarmIntent = {...identity,at:Date.now()};
  warmAttachmentOnLink(peer,identity.scope);
}

function warmAttachmentOnLink(peer: string, scope: string, token?: string): void {
  if (AppState.currentState !== 'active' || warmingAttachment || attachmentPath(peer) ||
      !attachmentBulkAllowed() || !p2pMeshController.hasNearbyAttachmentCandidate()) return;
  const now = Date.now();
  if (now - lastAttachmentWarm < 3_000 || now - (warmedAttachments.get(scope) ?? -Infinity) < 20_000) return;
  lastAttachmentWarm = now;
  warmingAttachment = true;
  attachmentTrace('warm_eligible');
  if (token) communicationQa('media_link_probe',undefined,0);
  void seekAttachmentRoute(peer,scope,token).then(sent => {
    // A missing or unusable session must not consume the per-friend cooldown.
    if (!sent) return;
    if (warmedAttachments.size >= 32) warmedAttachments.clear();
    warmedAttachments.set(scope,Date.now());
  }).catch(() => {}).finally(() => { warmingAttachment = false; });
}

export function canSendNativeAttachment(peer: string, typed = false): boolean {
  const route = transferPath(peer);
  return !!route && (!typed || route.path.typedAttachments === 1) && attachmentBulkAllowed();
}

export async function queueNativeAttachment(peer: string, name: string, bytes: Uint8Array, media?: DirectMedia): Promise<string> {
  const ctx = transferPath(peer);
  if (!ctx || (media && ctx.path.typedAttachments !== 1) || !(await currentAttachmentPath(ctx))) throw new Error('Open Nearby chat with this friend before sending a file.');
  return stageNativeAttachment(ctx,name,bytes,media);
}

// Local staging needs the saved peer identity. A live verified proof is required only
// to send. A peer already proved incompatible still uses its existing legacy policy.
export function canStageNativeMedia(peer: string): boolean {
  const identity = attachmentIdentity(peer), friend = findFriend(peer);
  if (!identity || !friend || !UmrahP2PBridge.isAvailable() || !attachmentBulkAllowed()) return false;
  const route = directLinks.verified(peer,directFriendKey(friend),Date.now());
  return !route || !p2pMeshController.hasLiveNearbyToken(route.token) || route.typedAttachments === 1;
}

export function prepareNativeAttachment(peer: string, typed: boolean) {
  const path = transferPath(peer);
  if (typed ? !canStageNativeMedia(peer) : (!UmrahP2PBridge.isAvailable() || !attachmentBulkAllowed())) return null;
  const owner = attachmentIdentity(peer);
  const origin=captureOperationOrigin();
  if (!owner || !origin?.pk || privateTransmissionBlocked()) return null;
  return (name: string, data: Uint8Array, media?: DirectMedia) => {
    if (!operationOriginCurrent(origin) || privateTransmissionBlocked() || (media && !typed) || attachmentIdentity(peer)?.scope !== owner.scope || !attachmentBulkAllowed()) {
      throw new Error('This nearby attachment is no longer authorized.');
    }
    if (media?.kind === 'image' && path) communicationQa('media_capture_session',path.path.binding,0);
    return stageNativeAttachment(owner,name,data,media);
  };
}

async function stageNativeAttachment(ctx: AttachmentOwner, name: string, bytes: Uint8Array, media?: DirectMedia): Promise<string> {
  const id = Crypto.randomUUID();
  const thumb=media?.kind==='image' || (!media && jpegFileName(name)) ? tinyPhoto(bytes) : undefined;
  await nativeAttachments.queue(ctx,id,name,bytes,media,thumb);
  communicationQa('media_queue',id,bytes.length,media?.kind === 'voice' ? 2 : media?.kind === 'image' ? 1 : 0);
  scheduleNativeAttachments();
  return id;
}

// A queued v3 control is only a request. It cannot prove erasure of a remote or exported copy.
export async function controlPrivateTransfer(peer:string,item:AttachmentView,action:import('./directAttachments').TransferAction){
  const owner=attachmentIdentity(peer),origin=captureOperationOrigin();
  const valid=()=>!!origin?.pk && operationOriginCurrent(origin) && !privateTransmissionBlocked() &&
    owner?.scope===item.scope && item.peer===peer && attachmentIdentity(peer)?.scope===item.scope;
  return !!owner && valid() && nativeAttachments.control(owner,item,action,valid);
}
export async function removePrivateAttachment(peer:string, item:AttachmentView, everyone:boolean) {
  const ctx = attachmentIdentity(peer);
  const origin = captureOperationOrigin();
  const current = () => !!origin?.pk && operationOriginCurrent(origin) && !privateTransmissionBlocked() &&
    ctx?.scope === item.scope && item.peer === peer && attachmentIdentity(peer)?.scope === item.scope;
  if (!ctx || !current()) return false;
  if (everyone) {
    await ensureFriendKeys();
    const friend = findFriend(peer);
    const age = Date.now() - item.created;
    if (!friend || !current() || !friendSessionsLoaded() || !friendSupportsV3(peer) || !item.mine ||
        age < 0 || age >= 86_400_000 || (!item.complete && item.offset === 0)) return false;
    const actual = (await nativeAttachments.list(ctx)).find(x => x.id === item.id && x.hash === item.hash && x.mine);
    if (!actual || actual.created !== item.created || !current() || !friendSupportsV3(peer) ||
        !await sendHiddenPayload(friend,{k:'del',id:attachmentRecallId(actual)})) return false;
  }
  return nativeAttachments.removeLocal(ctx,item.id,item.mine,item.hash,current);
}

export async function listNativeAttachments(peer: string) {
  const ctx = attachmentIdentity(peer);
  return ctx ? nativeAttachments.list(ctx) : [];
}

export async function readNativeAttachment(peer: string, id: string, mine: boolean) {
  const ctx = attachmentIdentity(peer);
  if (!ctx) return null;
  const result = await nativeAttachments.completed(ctx,id,mine);
  return attachmentIdentity(peer)?.scope === ctx.scope ? result : null;
}

function attachmentBulkAllowed(): boolean {
  const mesh = useMeshStore.getState();
  const app = useAppStore.getState();
  return bulkAllowed({continuity:app.continuityMode, sos:mesh.isSosActive || Object.values(mesh.peers).some(p => p.isSos),
    batteryPct:app.localBatteryPct, saver:app.batterySaverEnabled});
}

export function friendSupportsCalls(userId: string): boolean {
  return peerCap(userId)?.fcall === 1 && friendSupportsV3(userId);
}

export function directCallTransport(userId: string, memberId: number): string | undefined {
  const friend = findFriend(userId);
  const heard = directFriendHearings.get(userId);
  const now = Date.now();
  if (!friend || friend.memberId !== memberId || !heard || heard.memberId !== memberId ||
      heard.key !== friend.x25519PublicKey || !validCallHearing(now, heard.at) ||
      useFriendsStore.getState().isBlocked(userId, memberId) || !friendChatAllowed() || !captureOperationOrigin()) return;
  if (heard.fast && operationOriginCurrent(heard.fast.owner) && validCallHearing(now,heard.fast.at)) return heard.fast.transport;
  return heard.transport && !LIVE_TRANSPORTS.has(heard.transport) ? heard.transport : undefined;
}

export async function sendFriendCallInvite(userId: string, invite: FriendCallInvite, stillAuthorized: () => boolean): Promise<boolean> {
  const origin = captureOperationOrigin();
  const friend = findFriend(userId);
  if (!origin || !friend) return false;
  const authorized = () => {
    const route = directCallTransport(userId, friend.memberId);
    return !!route && LIVE_TRANSPORTS.has(route) && stillAuthorized() && operationOriginCurrent(origin) &&
      findFriend(userId)?.x25519PublicKey === friend.x25519PublicKey && friendSupportsCalls(userId);
  };
  if (!authorized()) return false;
  await ensureFriendKeys();
  if (!authorized()) return false;
  const body = buildDmBody(friend, Crypto.randomUUID(), Date.now(), invite, null);
  if (!body?.r || !await ensureFriendSessionCheckpoint() || !authorized()) return false;
  // Direct only. No courier, mailbox, persistent queue or legacy fallback.
  const sent = await p2pMeshController.sendPublic(body, 1, authorized);
  return (sent?.links ?? 0) > 0;
}
friendCallChannel.setInviteSender(sendFriendCallInvite);

/** Best-effort read control for visible v3 text. Never retain for resend after privacy or account changes. */
export async function sendPrivateReads(userId: string, ids: string[], visible: () => boolean): Promise<boolean> {
  const origin = captureOperationOrigin();
  const friend = findFriend(userId);
  if (!origin?.pk || !friend || !ids.length || ids.length > 8 || new Set(ids).size !== ids.length) return false;
  const peerKey = directFriendKey(friend);
  const authorized = () => {
    const current = findFriend(userId);
    const state = useFriendChatStore.getState();
    return !!current && !!peerKey && current.memberId === friend.memberId && directFriendKey(current) === peerKey &&
      operationOriginCurrent(origin) && !privateTransmissionBlocked() && useAppStore.persist.hasHydrated() &&
      useAppStore.getState().privacyReadReceipts === true && visible() && friendChatAllowed() &&
      !useFriendsStore.getState().isBlocked(userId, friend.memberId) && friendSupportsV3(userId) &&
      ids.every(id => {
        const scope = state.receiveScopes[id];
        return !!scope && canSendScopedReceipt(current,scope) &&
          !!state.chats[userId]?.some(m => m.id === id && canAcknowledgeRead(m));
      });
  };
  if (!authorized()) return false;
  await ensureFriendKeys();
  for (const id of ids) {
    if (!authorized() || !await hasDurableFriendDelivery(id,useFriendChatStore.getState().receiveScopes[id])) return false;
  }
  if (!authorized()) return false;
  const body = buildDmBody(friend, Crypto.randomUUID(), Date.now(), { k:'read', ids }, null);
  if (!body?.r || !await ensureFriendSessionCheckpoint() || !authorized()) return false;
  const sent = await p2pMeshController.sendPublic(body, 1, authorized);
  return (sent?.links ?? 0) > 0;
}
