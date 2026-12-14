/* eslint-disable */
// FROZEN COPY of Hajj & Umrah Offline Chat 11.7.1 (19d9aac) — used only to test that 11.8.0 still talks to 11.7.1 phones. Do not edit.
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage } from '@/store/persistStorage';
import {
  addFriendChatMessage,
  DM_MAX_AGE_MS,
  outboxHasRoom,
  setFriendChatStatus,
  type FriendChatMessage,
  type FriendOutboxItem,
} from './nearbyFriendsPolicy';

/** Request bookkeeping is kept for as long as a request can be answered (7 days, same as the Friends list). */
export const FRIEND_REQUEST_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TRACKED = 256;

/** An accepted friend ack is re-sent until the requester confirms it (or 10 minutes pass). */
export interface PendingAck {
  /** Requester's anonymous Nearby id (where the ack goes). */
  nid: number;
  /** The id the request was addressed to (our id at that time). */
  rid?: number;
  /** The requester's random request id, echoed so they can match the ack across id rotation / restarts. */
  q?: string;
  until: number;
  nextAt: number;
}

/** A friend request WE sent, keyed by its random request id (on disk: survives restarts and Nearby id rotation). */
export interface PendingFriendRequest {
  /** The other phone's anonymous Nearby id when we asked. */
  nid: number;
  /** Our own anonymous Nearby id when we asked. */
  myNid?: number;
  at: number;
  expiresAt: number;
}
const MAX_SEEN = 2000;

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
  /** Incoming DM ids already stored -> when (dedup across restarts, even after old messages are pruned). */
  seen: Record<string, number>;
  outbox: Record<string, FriendOutboxItem>;
  pendingAcks: Record<string, PendingAck>;
  lastRead: Record<string, number>;
  /** 1.2.1 (t511u/t512u): anonymous Nearby id -> friend userId, learned from verified friend traffic. Memory only. */
  nearbyToUser: Record<number, string>;
  noteNearbyUser: (nearbyId: number, userId: string) => void;
  add: (userId: string, m: FriendChatMessage) => void;
  setStatus: (userId: string, id: string, st: NonNullable<FriendChatMessage['st']>) => void;
  noteRequested: (nearbyId: number, at: number, myNearbyId?: number) => void;
  noteRequester: (userId: string, nearbyId: number, rid?: number, at?: number, q?: string) => void;
  notePendingReq: (q: string, req: PendingFriendRequest) => void;
  dropPendingReq: (q: string) => void;
  /** Records an incoming DM id; false if it was already seen. */
  markSeen: (id: string, at: number) => boolean;
  /** Queues a message; false (nothing queued) when the outbox is full for that friend or the phone. */
  queue: (item: FriendOutboxItem) => boolean;
  updateOutbox: (id: string, patch: Partial<FriendOutboxItem>) => void;
  dequeue: (id: string) => void;
  setPendingAck: (userId: string, ack: PendingAck | null) => void;
  markRead: (userId: string, at?: number) => void;
  clearChat: (userId: string) => void;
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
      seen: {},
      outbox: {},
      pendingAcks: {},
      lastRead: {},
      nearbyToUser: {},
      noteNearbyUser: (nearbyId, userId) =>
        set((s) => {
          if (s.nearbyToUser[nearbyId] === userId) return {};
          const next: Record<number, string> = { ...s.nearbyToUser, [nearbyId]: userId };
          const keys = Object.keys(next);
          if (keys.length > MAX_TRACKED) delete next[Number(keys[0])];
          return { nearbyToUser: next };
        }),
      add: (userId, m) => set((s) => ({ chats: { ...s.chats, [userId]: addFriendChatMessage(s.chats[userId] ?? [], m) } })),
      setStatus: (userId, id, st) =>
        set((s) => {
          const list = s.chats[userId];
          if (!list) return {};
          const next = setFriendChatStatus(list, id, st);
          return next === list ? {} : { chats: { ...s.chats, [userId]: next } };
        }),
      noteRequested: (nearbyId, at, myNearbyId) =>
        set((s) => ({
          requested: pruneTimes({ ...s.requested, [nearbyId]: at }, at),
          myReqIds: myNearbyId ? pruneTimes({ ...s.myReqIds, [myNearbyId]: at }, at) : s.myReqIds,
        })),
      noteRequester: (userId, nearbyId, rid, at = Date.now(), q) =>
        set((s) => {
          const requesterAt = pruneTimes({ ...s.requesterAt, [userId]: at }, at);
          const keep = <V,>(rec: Record<string, V>) => Object.fromEntries(Object.entries(rec).filter(([k]) => k in requesterAt)) as Record<string, V>;
          const requesterQ = { ...s.requesterQ };
          if (q) requesterQ[userId] = q;
          else delete requesterQ[userId];
          return {
            requesterAt,
            requesterNearbyId: keep({ ...s.requesterNearbyId, [userId]: nearbyId }),
            requesterRid: keep(rid ? { ...s.requesterRid, [userId]: rid } : s.requesterRid),
            requesterQ: keep(requesterQ),
          };
        }),
      notePendingReq: (q, req) =>
        set((s) => {
          const kept = Object.entries({ ...s.pendingReqs, [q]: req }).filter(([, r]) => r.expiresAt > req.at);
          kept.sort((a, b) => b[1].at - a[1].at);
          return { pendingReqs: Object.fromEntries(kept.slice(0, MAX_TRACKED)) };
        }),
      dropPendingReq: (q) =>
        set((s) => {
          if (!s.pendingReqs[q]) return {};
          const pendingReqs = { ...s.pendingReqs };
          delete pendingReqs[q];
          return { pendingReqs };
        }),
      markSeen: (id, at) => {
        if (get().seen[id] !== undefined) return false;
        set((s) => {
          let entries = Object.entries({ ...s.seen, [id]: at }).filter(([, t]) => at - t <= DM_MAX_AGE_MS);
          if (entries.length > MAX_SEEN) entries = entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_SEEN);
          return { seen: Object.fromEntries(entries) };
        });
        return true;
      },
      queue: (item) => {
        if (!get().outbox[item.id] && !outboxHasRoom(get().outbox, item.userId)) return false;
        set((s) => ({ outbox: { ...s.outbox, [item.id]: item } }));
        return true;
      },
      updateOutbox: (id, patch) =>
        set((s) => (s.outbox[id] ? { outbox: { ...s.outbox, [id]: { ...s.outbox[id]!, ...patch } } } : {})),
      dequeue: (id) =>
        set((s) => {
          if (!s.outbox[id]) return {};
          const outbox = { ...s.outbox };
          delete outbox[id];
          return { outbox };
        }),
      setPendingAck: (userId, ack) =>
        set((s) => {
          const pendingAcks = { ...s.pendingAcks };
          if (ack) pendingAcks[userId] = ack;
          else if (pendingAcks[userId]) delete pendingAcks[userId];
          else return {};
          return { pendingAcks };
        }),
      markRead: (userId, at = Date.now()) => set((s) => ((s.lastRead[userId] ?? 0) >= at ? {} : { lastRead: { ...s.lastRead, [userId]: at } })),
      clearChat: (userId) =>
        set((s) => {
          const chats = { ...s.chats };
          delete chats[userId];
          return { chats };
        }),
    }),
    {
      name: 'hajj-friend-chat-v1',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({
        chats: s.chats,
        requested: s.requested,
        myReqIds: s.myReqIds,
        requesterNearbyId: s.requesterNearbyId,
        requesterRid: s.requesterRid,
        requesterAt: s.requesterAt,
        pendingReqs: s.pendingReqs,
        requesterQ: s.requesterQ,
        seen: s.seen,
        outbox: s.outbox,
        pendingAcks: s.pendingAcks,
        lastRead: s.lastRead,
      }),
    },
  ),
);
