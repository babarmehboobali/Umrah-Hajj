import { usePeopleNearbyStore } from './usePeopleNearbyStore';
import { PRESENCE_EXPIRE_MS } from './nearbyPolicy';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import {
  addFriendChatMessage,
  applyFriendControl,
  localRemoval,
  DM_MAX_AGE_MS,
  outboxHasRoom,
  setFriendChatStatus,
  type FriendChatMessage,
  type FriendOutboxItem,
} from './nearbyFriendsPolicy';

/** Request bookkeeping is kept for as long as a request can be answered (7 days, same as the Friends list). */
export const FRIEND_REQUEST_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TRACKED = 256;

/**
 * 1.4.0 / 11.9.0: a delivery receipt (or accept confirmation) we owe a friend. Kept on disk and re-sent with back-off for
 * 24 h, and on every radio link-up, because a receipt is a single frame on a lossy local radio: before, it was sent once
 * and, if the sender's phone missed it, the message stayed on one tick until the sender happened to re-send it.
 */
export interface PendingReceipt {
  id: string;
  userId: string;
  reset?: boolean;
  /** Identity scope for journaled-text receipts. Required at every transport boundary. */
  receiveScope?: string;
  atomicLegacyText?: true;
  tries: number;
  nextAt: number;
  until: number;
  /** Last ATTEMPT (schedule and the 15 s link-wake replay gap); set whether or not anything left the phone. */
  lastAt: number;
  /**
   * Gate M2: last successful TRANSPORT SUBMISSION of this receipt (radio links > 0, courier or bridge). Kept in the
   * encrypted chat snapshot so the 3 s duplicate gap survives a restart. It is a separate state from the recipient's
   * durable copy (`seen`) and from the sender's Delivered: the obligation stays owed until it expires.
   */
  sentAt?: number;
}

/** An accepted friend ack is re-sent until the requester confirms it (or the 7-day request lifetime ends). */
export interface PendingAck {
  replyKey?: string;
  proof?: string;
  lastAt?: number;
  lastWakeAt?: number;
  misses?: number;
  /** Requester's anonymous Nearby id (where the ack goes). */
  nid: number;
  /** The id the request was addressed to (our id at that time). */
  rid?: number;
  /** The requester's random request id, echoed so they can match the ack across id rotation / restarts. */
  q?: string;
  until: number;
  nextAt: number;
  /** 1.4.0 / 11.9.0: retries so far (back-off) and group-mesh sends so far. */
  tries?: number;
  mesh?: number;
}

/** A friend request WE sent, keyed by its random request id (on disk: survives restarts and Nearby id rotation). */
export interface PendingFriendRequest {
  /** Retain the verified acceptance until expiry to answer a lost private confirmation. */
  acceptedUser?: string;
  /** The other phone's anonymous Nearby id when we asked. */
  nid: number;
  /** Our own anonymous Nearby id when we asked. */
  myNid?: number;
  at: number;
  expiresAt: number;
  retry?: import('./friendRequestProof').RetryRequest;
}
// Process-only evidence. Anonymous advertisements do not renew this clock.
const nearbyAliasEvidence = new Map<number, { at: number; token?: string; directSampleAt?: number }>();
const MAX_SEEN = 2000;
const STORAGE_KEY = 'hajj-friend-chat-v1';

type FriendChatSave = { status: 'pending' | 'saved' | 'failed'; retryOnFailure: boolean };
let latestFriendChatSave: FriendChatSave | undefined;

const friendChatStorage = {
  ...persistStateStorage,
  async setItem(name: string, value: string) {
    const save: FriendChatSave = { status:'pending', retryOnFailure:false };
    latestFriendChatSave = save;
    const saved = await persistStateStorage.setItem(name,value);
    save.status = saved === false ? 'failed' : 'saved';
    if (save.status === 'failed' && save.retryOnFailure && latestFriendChatSave === save) {
      // Coalesce replays into a single repair after a failed write. Snapshot current state.
      useFriendChatStore.setState(state => state);
    }
  },
  removeItem(name: string) {
    latestFriendChatSave = undefined;
    return persistStateStorage.removeItem(name);
  },
};

function retryFailedFriendChatSave(): void {
  const save = latestFriendChatSave;
  if (save?.status === 'pending') save.retryOnFailure = true;
  if (save?.status === 'failed') useFriendChatStore.setState(state => state);
}

function withSeen(seen: Record<string, number>, id: string, at: number) {
  const entries = Object.entries(seen).filter(([other, t]) => other !== id && at - t <= DM_MAX_AGE_MS);
  const retained = entries.length < MAX_SEEN ? entries : entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_SEEN - 1);
  return { ...Object.fromEntries(retained), [id]: at };
}

/** Read the same durable store after the queued Zustand snapshot write. */
export async function hasDurableFriendDelivery(id: string, scope?: string): Promise<boolean> {
  try {
    const raw = await persistStateStorage.getItem(STORAGE_KEY);
    const saved = raw && JSON.parse(raw)?.state;
    return !!saved && typeof saved.seen?.[id] === 'number' &&
      (scope === undefined || saved.receiveScopes?.[id] === scope);
  } catch {
    return false;
  }
}

/** QA read-back of the atomic sender-side Delivered/outbox snapshot. */
export async function hasDurableSentReceipt(userId: string, id: string): Promise<boolean> {
  try {
    const raw = await persistStateStorage.getItem(STORAGE_KEY);
    const saved = raw && JSON.parse(raw)?.state;
    const rows: FriendChatMessage[] | undefined = saved?.chats?.[userId];
    return !!saved && !saved.outbox?.[id] && !!rows?.some(row => row.mine && row.id === id && row.st === 'delivered');
  } catch { return false; }
}

function pruneTimes<K extends string | number>(rec: Record<K, number>, now: number): Record<K, number> {
  const entries = Object.entries(rec) as [string, number][];
  const kept = entries.filter(([, at]) => now - at <= FRIEND_REQUEST_KEEP_MS && at <= now + 60_000);
  kept.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(kept.slice(0, MAX_TRACKED)) as Record<K, number>;
}

/**
 * 1.1.2: private 1:1 chats with friends over the Nearby radio (works without a shared group).
 * 1.2.1 (t509u/t510u): request bookkeeping and the outbox are kept on disk (an app restart no longer breaks a pending
 * friend request or drops unsent messages); read markers for the Chats list.
 */
interface FriendChatState {
  chats: Record<string, FriendChatMessage[]>;
  /** Anonymous Nearby ids we sent a request to -> when (an ack is only accepted for one of these). */
  requested: Record<number, number>;
  /** Our own anonymous Nearby ids that we sent requests FROM -> when (an ack addressed to one of them is for us). */
  myReqIds: Record<number, number>;
  /** userId -> anonymous Nearby id of a phone that sent us a request (to route the ack). */
  requesterNearbyId: Record<string, number>;
  /** userId -> the Nearby id that request was addressed to (our id then; echoed in the ack as `rid`). */
  requesterRid: Record<string, number>;
  /** userId -> when we noted the request (for pruning). */
  requesterAt: Record<string, number>;
  /** requestId -> request we sent. */
  pendingReqs: Record<string, PendingFriendRequest>;
  /** userId -> the requestId of THEIR request to us (echoed in our ack). */
  requesterQ: Record<string, string>;
  requesterProof: Record<string, string>;
  requesterReplyKey: Record<string, string>;
  /** Incoming DM ids already stored -> when (dedup across restarts, even after old messages are pruned). */
  seen: Record<string, number>;
  receiveScopes: Record<string, string>;
  outbox: Record<string, FriendOutboxItem>;
  pendingAcks: Record<string, PendingAck>;
  pendingReceipts: Record<string, PendingReceipt>;
  setPendingReceipt: (key: string, r: PendingReceipt | null) => void;
  lastRead: Record<string, number>;
  mediaClearedAt: Record<string, number>;
  /** 1.2.1 (t511u/t512u): anonymous Nearby id -> friend userId, learned from verified friend traffic. Memory only. */
  nearbyToUser: Record<number, string>;
  noteNearbyUser: (nearbyId: number, userId: string, at?: number, token?: string) => void;
  observeAnonymousId: (nearbyId: number, at: number, token?: string) => void;
  add: (userId: string, m: FriendChatMessage) => void;
  addReceivedText: (userId: string, m: FriendChatMessage, at: number, receipt?: PendingReceipt) => boolean;
  commitJournaledText: (userId: string, message: FriendChatMessage, receipt: PendingReceipt) => boolean;
  setStatus: (userId: string, id: string, st: NonNullable<FriendChatMessage['st']>) => void;
  noteRequested: (nearbyId: number, at: number, myNearbyId?: number) => void;
  noteRequester: (userId: string, nearbyId: number, rid?: number, at?: number, q?: string, proof?: string, replyKey?: string) => void;
  notePendingReq: (q: string, req: PendingFriendRequest) => void;
  dropPendingReq: (q: string) => void;
  failPendingReq: (q: string) => void;
  /** Records an incoming DM id; false if it was already seen. */
  markSeen: (id: string, at: number) => boolean;
  /** Queues a message; false (nothing queued) when the outbox is full for that friend or the phone. */
  queue: (item: FriendOutboxItem) => boolean;
  updateOutbox: (id: string, patch: Partial<FriendOutboxItem>) => void;
  dequeue: (id: string) => void;
  confirmDelivery: (userId: string, id: string) => void;
  setPendingAck: (userId: string, ack: PendingAck | null) => void;
  markRead: (userId: string, at?: number) => void;
  removeHere: (userId: string, target: FriendChatMessage) => void;
  clearChat: (userId: string) => void;
  /** 1.3.0: reaction / edit / delete-for-everyone. */
  applyControl: (userId: string, ctl: Parameters<typeof applyFriendControl>[1], byMe: boolean, at: number) => void;
}

export const useFriendChatStore = create<FriendChatState>()(
  persist(
    (set, get) => ({
      chats: {},
      requested: {},
      myReqIds: {},
      requesterNearbyId: {},
      requesterRid: {},
      requesterAt: {},
      pendingReqs: {},
      requesterQ: {},
      requesterProof: {},
      requesterReplyKey: {},
      seen: {},
      receiveScopes: {},
      outbox: {},
      pendingAcks: {},
      pendingReceipts: {},
      lastRead: {},
      mediaClearedAt: {},
      nearbyToUser: {},
      noteNearbyUser: (nearbyId, userId, at = Date.now(), token) => {
        const aliases = get().nearbyToUser;
        const previous = nearbyAliasEvidence.get(nearbyId);
        if (previous && previous.at > at) return;
        const oldIds = Object.keys(aliases).map(Number).filter(id => aliases[id] === userId && id !== nearbyId);
        if (oldIds.some(id => (nearbyAliasEvidence.get(id)?.at ?? 0) > at)) return;
        for (const id of oldIds) {
          const proof = nearbyAliasEvidence.get(id);
          if (proof) {
            // Only retire a later public sample when it came from the same direct session.
            // A fresh unbound sample or a different person reusing this id must survive.
            const until = proof.directSampleAt !== undefined && proof.directSampleAt <= at &&
              at - proof.at <= PRESENCE_EXPIRE_MS ? proof.directSampleAt : proof.at;
            usePeopleNearbyStore.getState().retireSample(`m${id}`,until);
          }
          nearbyAliasEvidence.delete(id);
        }
        nearbyAliasEvidence.delete(nearbyId);
        nearbyAliasEvidence.set(nearbyId, { at, token: token ?? (aliases[nearbyId] === userId ? previous?.token : undefined) });
        if (aliases[nearbyId] === userId && oldIds.length === 0) return;
        const next = { ...aliases };
        for (const id of oldIds) delete next[id];
        next[nearbyId] = userId;
        if (nearbyAliasEvidence.size > MAX_TRACKED) {
          const oldest = nearbyAliasEvidence.keys().next().value!;
          nearbyAliasEvidence.delete(oldest);
          delete next[oldest];
        }
        set({ nearbyToUser: next });
      },
      observeAnonymousId: (nearbyId, at, token) => {
        const aliases = get().nearbyToUser;
        if (!aliases[nearbyId]) return;
        const previous = nearbyAliasEvidence.get(nearbyId);
        if (previous && at >= previous.at && at - previous.at <= PRESENCE_EXPIRE_MS &&
            !(token && previous.token && token !== previous.token)) {
          // This is an upper bound for UI cleanup only. It never renews the verified binding.
          if (token && previous.token === token) previous.directSampleAt = Math.max(previous.directSampleAt ?? previous.at, at);
          else previous.directSampleAt = undefined;
          return;
        }
        nearbyAliasEvidence.delete(nearbyId);
        const next = { ...aliases };
        delete next[nearbyId];
        set({ nearbyToUser: next });
      },
      add: (userId, m) => set((s) => ({ chats: { ...s.chats, [userId]: addFriendChatMessage(s.chats[userId] ?? [], m) } })),
      addReceivedText: (userId, message, at, receipt) => {
        const { chats, seen, pendingReceipts } = get();
        if (seen[message.id] !== undefined || (receipt && (receipt.id !== message.id || receipt.userId !== userId))) return false;
        const rows = addFriendChatMessage(chats[userId] ?? [],message,true);
        if (!rows.some(row => row.id === message.id && !row.mine && !row.sys)) return false;
        const receipts = receipt ? {...pendingReceipts,[message.id]:receipt} : pendingReceipts;
        if (receipt && Object.keys(receipts).length > 200) delete receipts[Object.keys(receipts)[0]!];
        // Legacy has no receive ratchet. Keep its text, seen marker and receipt intent in one encrypted snapshot.
        set({ chats:{...chats,[userId]:rows}, seen:withSeen(seen,message.id,at), pendingReceipts:receipts });
        return true;
      },
      commitJournaledText: (userId, message, receipt) => {
        const scope = receipt.receiveScope;
        if (!scope) return false;
        const {chats,seen,receiveScopes,pendingReceipts} = get();
        const id = message.id;
        const list = chats[userId] ?? [];
        const knownScope = receiveScopes[id];
        if (knownScope && knownScope !== scope) return false;
        const alreadySeen = seen[id] !== undefined;
        const rows = alreadySeen ? list : addFriendChatMessage(list,message,true);
        if ((!alreadySeen || !knownScope) && !rows.some(row => row.id === id && !row.mine && !row.sys)) return false;
        const freshSeen = alreadySeen ? seen : withSeen(seen,id,receipt.lastAt);
        const scopes = Object.fromEntries(Object.entries({...receiveScopes,[id]:scope}).filter(([key]) => freshSeen[key] !== undefined));
        // One persisted chat snapshot includes the logical message, its peer-bound seen marker and the receipt intent.
        // Gate M2: a renewed receipt intent keeps the last successful submission of the same receipt.
        const sentAt = pendingReceipts[id]?.sentAt;
        const receipts = {...pendingReceipts,[id]:sentAt && !receipt.sentAt ? {...receipt,sentAt} : receipt};
        const keys = Object.keys(receipts);
        if (keys.length > 200) delete receipts[keys[0]!];
        set({
          chats: alreadySeen ? chats : {...chats,[userId]:rows},
          seen:freshSeen, receiveScopes:scopes, pendingReceipts:receipts,
        });
        return true;
      },
      setStatus: (userId, id, st) => {
        const { chats } = get();
        const list = chats[userId];
        const next = list && setFriendChatStatus(list,id,st);
        // Calling a persisted setter triggers a write even when its updater returns an empty object.
        if (next !== list && next) set({ chats: { ...chats, [userId]: next } });
        else retryFailedFriendChatSave();
      },
      noteRequested: (nearbyId, at, myNearbyId) =>
        set((s) => ({
          requested: pruneTimes({ ...s.requested, [nearbyId]: at }, at),
          myReqIds: myNearbyId ? pruneTimes({ ...s.myReqIds, [myNearbyId]: at }, at) : s.myReqIds,
        })),
      noteRequester: (userId, nearbyId, rid, at = Date.now(), q, proof, replyKey) =>
        set((s) => {
          const requesterAt = pruneTimes({ ...s.requesterAt, [userId]: at }, at);
          const keep = <V,>(rec: Record<string, V>) => Object.fromEntries(Object.entries(rec).filter(([k]) => k in requesterAt)) as Record<string, V>;
          const requesterReplyKey = { ...s.requesterReplyKey };
          if (replyKey) requesterReplyKey[userId] = replyKey;
          else delete requesterReplyKey[userId];
          const requesterProof = { ...s.requesterProof };
          if (proof) requesterProof[userId] = proof;
          else delete requesterProof[userId];
          const requesterQ = { ...s.requesterQ };
          if (q) requesterQ[userId] = q;
          else delete requesterQ[userId];
          return {
            requesterAt,
            requesterNearbyId: keep({ ...s.requesterNearbyId, [userId]: nearbyId }),
            requesterRid: keep(rid ? { ...s.requesterRid, [userId]: rid } : s.requesterRid),
            requesterQ: keep(requesterQ),
            requesterProof: keep(requesterProof),
            requesterReplyKey: keep(requesterReplyKey),
          };
        }),
      notePendingReq: (q, req) =>
        set((s) => {
          const kept = Object.entries({ ...s.pendingReqs, [q]: req }).filter(([, r]) => r.expiresAt > req.at);
          kept.sort((a, b) => b[1].at - a[1].at);
          const pendingReqs = Object.fromEntries(kept.slice(0, MAX_TRACKED));
          if (req.acceptedUser && s.requested[req.nid] === req.at) {
            const requested = { ...s.requested };
            delete requested[req.nid];
            return { pendingReqs, requested };
          }
          return { pendingReqs };
        }),
      dropPendingReq: (q) =>
        set((s) => {
          const completed = s.pendingReqs[q];
          if (!completed) return {};
          const pendingReqs = { ...s.pendingReqs };
          delete pendingReqs[q];
          if (s.requested[completed.nid] === completed.at) {
            const requested = { ...s.requested };
            delete requested[completed.nid];
            return { pendingReqs, requested };
          }
          return { pendingReqs };
        }),
      failPendingReq: (q) =>
        set((s) => {
          const failed = s.pendingReqs[q];
          if (!failed) return {}; // An acknowledgement may already have completed this request.
          const pendingReqs = { ...s.pendingReqs };
          delete pendingReqs[q];
          const requested = { ...s.requested };
          if (requested[failed.nid] === failed.at) delete requested[failed.nid];
          return { pendingReqs, requested };
        }),
      markSeen: (id, at) => {
        if (get().seen[id] !== undefined) return false;
        set(s => ({ seen: withSeen(s.seen, id, at) }));
        return true;
      },
      queue: (item) => {
        if (!get().outbox[item.id] && !outboxHasRoom(get().outbox, item.userId)) return false;
        set((s) => ({ outbox: { ...s.outbox, [item.id]: item } }));
        return true;
      },
      updateOutbox: (id, patch) => {
        const { outbox } = get();
        const item = outbox[id];
        if (!item) return retryFailedFriendChatSave();
        set({ outbox:{...outbox,[id]:{...item,...patch}} });
      },
      dequeue: (id) => {
        const current = get().outbox;
        if (!current[id]) return retryFailedFriendChatSave();
        const outbox = { ...current };
        delete outbox[id];
        set({ outbox });
      },
      confirmDelivery: (userId, id) => {
        const { chats, outbox } = get();
        const queued = outbox[id];
        if (queued && queued.userId !== userId) return;
        const list = chats[userId];
        const next = list && setFriendChatStatus(list,id,'delivered');
        if (!queued && next === list) return retryFailedFriendChatSave();

        // Persist the queue removal and the visible delivery state in one snapshot.
        const update: Partial<FriendChatState> = {};
        if (queued) {
          update.outbox = { ...outbox };
          delete update.outbox[id];
        }
        if (next && next !== list) update.chats = { ...chats, [userId]: next };
        set(update);
      },
      setPendingAck: (userId, ack) =>
        set((s) => {
          const pendingAcks = { ...s.pendingAcks };
          if (ack) pendingAcks[userId] = ack;
          else if (pendingAcks[userId]) delete pendingAcks[userId];
          else return {};
          return { pendingAcks };
        }),
      setPendingReceipt: (key, r) =>
        set((s) => {
          const pendingReceipts = { ...s.pendingReceipts };
          if (r) {
            pendingReceipts[key] = r;
            const keys = Object.keys(pendingReceipts);
            if (keys.length > 200) delete pendingReceipts[keys[0]!];
          } else if (pendingReceipts[key]) delete pendingReceipts[key];
          else return {};
          return { pendingReceipts };
        }),
      markRead: (userId, at = Date.now()) => set((s) => ((s.lastRead[userId] ?? 0) >= at ? {} : { lastRead: { ...s.lastRead, [userId]: at } })),
      applyControl: (userId, ctl, byMe, at) =>
        set((s) => {
          const list = s.chats[userId];
          if (!list) return {};
          const next = applyFriendControl(list, ctl, byMe, at);
          return next === list ? {} : { chats: { ...s.chats, [userId]: next } };
        }),
      removeHere: (userId, target) => set(s => {
        const rows = s.chats[userId];
        if (!rows) return s;
        const next = localRemoval(rows,target);
        if (next === rows) return s;
        const outbox = {...s.outbox};
        const queued = outbox[target.id];
        if (target.mine && queued?.userId === userId && !queued.hidden) delete outbox[target.id];
        return {chats:{...s.chats,[userId]:next},outbox};
      }),
      clearChat: (userId) =>
        set((s) => {
          const chats = { ...s.chats };
          delete chats[userId];
          return { chats, mediaClearedAt: { ...s.mediaClearedAt, [userId]: Date.now() } };
        }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => friendChatStorage),
      partialize: (s) => ({
        chats: s.chats,
        mediaClearedAt: s.mediaClearedAt,
        requested: s.requested,
        myReqIds: s.myReqIds,
        requesterNearbyId: s.requesterNearbyId,
        requesterRid: s.requesterRid,
        requesterAt: s.requesterAt,
        pendingReqs: s.pendingReqs,
        requesterQ: s.requesterQ,
        requesterProof: s.requesterProof,
        requesterReplyKey: s.requesterReplyKey,
        seen: s.seen,
        receiveScopes: s.receiveScopes,
        outbox: s.outbox,
        pendingAcks: s.pendingAcks,
        pendingReceipts: s.pendingReceipts,
        lastRead: s.lastRead,
      }),
    },
  ),
);


/** Confirmed only when the selected endpoint signed a storage receipt. Acceptance is a separate state. */
export function hasStoredRequest(rows: Record<string, PendingFriendRequest>, nid: number, requestedAt: number | undefined, now = Date.now()): boolean {
  const matching = Object.values(rows).filter(row => row.nid === nid && row.at === requestedAt && row.expiresAt >= now);
  return matching.length === 1 && !matching[0]!.acceptedUser && !!matching[0]!.retry?.receivedAt;
}

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useFriendChatStore);
