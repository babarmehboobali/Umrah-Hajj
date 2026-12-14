import { seekRelayEgress, verifiedRelayEgress, clearFriendContinuations, friendContinuationAdmission } from './nearbyFriends';
import { handlePrivateRange, handleNativeAttachmentBody, attachNativeAttachmentEvents, noteNativeAttachmentLink } from './nearbyFriends';
import { enabled as privateRequests } from './friendRendezvous';
import { useFriendChatStore } from './useFriendChatStore';
import { flushPrivateFriendAcks, handlePrivateFriendBox, retryFriendRequests, stopPrivateAcceptanceWake } from './nearbyFriends';
import { secureStorageStatus } from '@/store/secureKv';
import { enabled as receiptEnabled, beaconKeys, noteReceiptKey, resetReceiptSession } from './friendRequestProof';
/**
 * 11.6.0 (t470u): SmartPath presence v1 on the shared public channel, so Hajj & Umrah phones and RoamMesh phones see
 * each other in People nearby, can send friend requests and chat 1:1 privately. Groups stay separate: this channel
 * never carries group traffic, and RoamMesh public-room messages are NOT shown here (they only prove someone is near).
 *
 * 11.7.1 (t509u–t512u):
 *  - the channel always listens for FRIEND traffic (sealed DMs, acks, receipts), even with "Show me to people nearby"
 *    off — before, hiding from People nearby also cut every private friend chat until the friend joined a group;
 *  - a friend outbox tick re-sends unconfirmed private messages (store-and-forward);
 *  - presence announces only a nickname the user chose — never the real profile name (privacy). Friends get the real
 *    name in the signed request/ack and, sealed, with each DM; People nearby then shows a friend by that name.
 */
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { makePresenceBody, nearbyChannelKeyBase64, parseNearbyBody, parsePresenceBody, PRESENCE_EVERY_MS, PRESENCE_TTL, sanitizeNick } from './nearbyPolicy';
import { usePeopleNearbyStore } from './usePeopleNearbyStore';
import { flushFriendOutbox, handleNearbyFriendBody } from './nearbyFriends';
import { ensureFriendSessions } from './friendSessions';
import { announcedNick, announcedNickOrName } from './nearbyFriendsPolicy';
import { announcesPresence, publicNickFor } from '@/features/privacy/visibility';
import { useAppStore } from '@/store/useAppStore';

const KEY = nearbyChannelKeyBase64();
/** "Show me to people nearby" on: presence + People list. */
let attached = false;
/** The shared channel listens (always while the service runs: friend chat). */
let channelOn = false;
let timer: ReturnType<typeof setInterval> | null = null;
let outboxTimer: ReturnType<typeof setInterval> | null = null;
let startupWake: ReturnType<typeof setTimeout> | null = null;
const linkWakes = new Set<ReturnType<typeof setTimeout>>();
let channelGeneration = 0;
let lastAt = -Infinity;
let sendingPresence = false;
export const FRIEND_OUTBOX_TICK_MS = 5_000;

/** The nickname this phone announces: only a chosen one ('' otherwise; others show a Guest-#### for us). */
export function myNearbyNick(): string {
  const st = usePeopleNearbyStore.getState();
  return publicNickFor(useAppStore.getState().visibility, announcedNick(st.nick, st.nickOrigin, sanitizeNick));
}

/**
 * 11.9.0 (t601u): the name in the "here" ping that puts this phone in People nearby so it can be added as a friend: with
 * "Visible to others" = Everyone (default) the chosen nickname, else the profile display name; Friends only / Hidden:
 * nothing. Only the presence ping uses it; chosen-nickname-only rules elsewhere are unchanged.
 */
export function myPresenceNick(): string {
  const st = usePeopleNearbyStore.getState();
  const app = useAppStore.getState();
  return publicNickFor(app.visibility, announcedNickOrName(st.nick, st.nickOrigin, app.profile.displayName, sanitizeNick));
}

export async function sendPresence(force = false): Promise<boolean> {
  if (!attached || !p2pMeshController.isRunning()) return false;
  const st = usePeopleNearbyStore.getState();
  if (!st.visible) return false;
  // Friends only / Hidden: no public "here" ping, so this phone is not in anyone's nearby or people list.
  if (!announcesPresence(useAppStore.getState().visibility)) return false;
  const now = Date.now();
  if (sendingPresence || (!force && now - lastAt < 5_000)) return false;
  const allowed = () => attached && usePeopleNearbyStore.getState().visible && usePeopleNearbyStore.persist.hasHydrated() &&
    useAppStore.persist.hasHydrated() && announcesPresence(useAppStore.getState().visibility);
  sendingPresence = true;
  try {
    const keys = receiptEnabled && secureStorageStatus().mode === 'encrypted'
      ? await beaconKeys(p2pMeshController.getNearbySenderId(now), now, allowed) : {};
    if ((privateRequests && !keys.rb) || !allowed()) return false;
    const res = await p2pMeshController.sendPublic({ ...makePresenceBody(myPresenceNick(), now), ...keys }, PRESENCE_TTL, allowed);
    if (!res || res.links === 0) return false;
    lastAt = Date.now();
    return true;
  } finally {
    sendingPresence = false;
  }
}

function attach(visible: boolean, listen: boolean = visible): void {
  if (visible !== attached) {
    attached = visible;
    if (receiptEnabled && !visible) { resetReceiptSession(); clearFriendContinuations(); }
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (startupWake !== null) {
      clearTimeout(startupWake);
      startupWake = null;
    }
    if (visible) {
      timer = setInterval(() => void sendPresence(true), PRESENCE_EVERY_MS);
      startupWake = setTimeout(() => {
        startupWake = null;
        void sendPresence();
      }, 3_000);
    } else {
      usePeopleNearbyStore.getState().clearPeople();
    }
  }
  if (listen === channelOn) return;
  channelOn = listen;
  const generation = ++channelGeneration;
  for (const wake of linkWakes) clearTimeout(wake);
  linkWakes.clear();
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
  if (listen) outboxTimer = setInterval(() => void flushFriendOutbox(), FRIEND_OUTBOX_TICK_MS);
  if (listen) attachNativeAttachmentEvents();
  else stopPrivateAcceptanceWake();
  p2pMeshController.setPublicChannel(
    listen
      ? {
          keyBase64: KEY,
          onPrivateFriendBox: handlePrivateFriendBox,
          friendContinuationAdmission,
          onLinkUp: () => {
            if (!channelOn || generation !== channelGeneration) return;
            void flushPrivateFriendAcks(Date.now(), true).catch(() => undefined);
            if (receiptEnabled) void retryFriendRequests(Date.now(), true, undefined, true).catch(() => undefined);
            // Native link readiness can precede a usable broadcast path. Try now and keep
            // one existing trailing wake, including the remainder of the successful-send cooldown.
            void sendPresence().catch(() => false);
            const presenceDelay = Math.max(1_500, lastAt + 5_000 - Date.now());
            // The public beacon cooldown must not delay the private outbox.
            const schedule = (delay: number, task: () => void) => {
              const wake = setTimeout(() => {
                linkWakes.delete(wake);
                if (!channelOn || generation !== channelGeneration) return;
                task();
              }, delay);
              linkWakes.add(wake);
            };
            schedule(1_500, () => void flushFriendOutbox(Date.now(), true));
            schedule(presenceDelay, () => void sendPresence());
          },
          onNearbyAttachmentLink: noteNativeAttachmentLink,
          verifiedRelayEgress,
          seekRelayEgress,
          onDirectMedia: handleNativeAttachmentBody,
          onPrivateRange: handlePrivateRange,
          onBody: (raw, senderId, hops, _frameId, transport, ingressToken) => {
            const now = Date.now();
            if (handleNearbyFriendBody(raw, senderId, now, hops, transport, ingressToken)) return;
            if (!attached) return;
            const here = parsePresenceBody(raw, now);
            if (here) {
              useFriendChatStore.getState().observeAnonymousId(senderId, now, hops === 1 && transport === 'nearby' ? ingressToken : undefined);
              if (hops === 1 && receiptEnabled) {
                const newPeer = noteReceiptKey(senderId, (raw as { rk?: unknown }).rk, now, (raw as { rb?: unknown }).rb);
                const chat = useFriendChatStore.getState();
                const shown = chat.requested[senderId];
                if (shown && Object.values(chat.pendingReqs).some(row => row.nid === senderId && row.at === shown &&
                    row.retry?.proof.privateBox && row.retry.proof.key !== (raw as { rk?: unknown }).rk)) {
                  const requested = { ...chat.requested };
                  delete requested[senderId];
                  useFriendChatStore.setState({ requested });
                }
                void retryFriendRequests(now, true, senderId, newPeer).catch(() => undefined);
              }
              usePeopleNearbyStore.getState().notePerson({ senderKey: `m${senderId}`, nick: here.nick, lastSeen: now, hops, app: here.app });
              return;
            }
            const msg = parseNearbyBody(raw, now);
            if (msg) useFriendChatStore.getState().observeAnonymousId(senderId, now, hops === 1 && transport === 'nearby' ? ingressToken : undefined);
            if (msg) usePeopleNearbyStore.getState().notePerson({ senderKey: `m${senderId}`, nick: msg.nick, lastSeen: now, hops, app: 'rm' });
          },
        }
      : null,
  );
}

/** Follows the "Show me to people nearby" switch; friend chat always listens. Returns an unsubscribe. */
export function startPeopleNearby(): () => void {
  // 11.8.0: load forward-secret friend sessions from the encrypted store before friend frames arrive.
  void ensureFriendSessions();
  attach(usePeopleNearbyStore.getState().visible, true);
  const unsub = usePeopleNearbyStore.subscribe((s) => attach(s.visible, true));
  const stopPrivacy = receiptEnabled ? useAppStore.subscribe((current, previous) => {
    if (announcesPresence(current.visibility) !== announcesPresence(previous.visibility)) { resetReceiptSession(); clearFriendContinuations(); }
  }) : undefined;
  return () => {
    stopPrivacy?.();
    if (receiptEnabled) { resetReceiptSession(); clearFriendContinuations(); }
    unsub();
    attach(false, false);
  };
}
