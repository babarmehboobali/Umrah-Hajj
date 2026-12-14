import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, persistWriteAllowed, registerPersistedStore } from './persistStorage';
import { secureSetEncryptedItem } from './secureKv';
import { consentMeshEnabled } from '@/features/consentMesh/flags';
import type { InvitationRecord } from '@/features/consentMesh/invitationWire';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import type { PilgrimRole } from '@/types';
import { migrateRole, verifyProfileQr, type ProfileQrClaims } from '@/engines/ProfileIdentity';

/** Pending friend requests expire after 7 days. */
export const FRIEND_REQUEST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FRIENDS = 250;
const MAX_REQUESTS = 100;
const MAX_BLOCKED = 250;

export interface FriendContact {
  userId: string;
  memberId: number;
  displayName: string;
  role: PilgrimRole;
  ed25519PublicKeyHex: string;
  x25519PublicKey?: string;
  addedAtMs: number;
  lastSeenMs?: number;
  avatarUri?: string;
  /**
   * §99 step 3, A23 (U041): set by "Mark as verified" after comparing safety numbers. Counts only while
   * `verifiedEd25519Hex` is still this friend's key (see isFriendVerified). Local only, never sent.
   */
  verified?: boolean;
  verifiedEd25519Hex?: string;
  verifiedAtMs?: number;
}

/** A23: verified, and the verified identity key is still the friend's current key. */
export function isFriendVerified(f: Pick<FriendContact, 'verified' | 'verifiedEd25519Hex' | 'ed25519PublicKeyHex'> | undefined | null): boolean {
  if (!f || f.verified !== true || !f.verifiedEd25519Hex || !f.ed25519PublicKeyHex) return false;
  return f.verifiedEd25519Hex.toLowerCase() === f.ed25519PublicKeyHex.toLowerCase();
}

export interface FriendRequestItem {
  id: string;
  direction: 'incoming' | 'outgoing';
  userId: string;
  memberId: number;
  displayName: string;
  role: PilgrimRole;
  ed25519PublicKeyHex: string;
  x25519PublicKey?: string;
  createdAtMs: number;
  expiresAtMs: number;
  deliveredOverMesh: boolean;
}

export interface BlockedUser {
  userId: string;
  memberId?: number;
  displayName: string;
  blockedAtMs: number;
}

interface FriendsState {
  friends: FriendContact[];
  /** Identity that owns each previously used short thread alias, including removed contacts. */
  accountKeys: Record<string, string>;
  consentMeshInvitations: Record<string, InvitationRecord>;
  canUseIdentity: (claims: Pick<ProfileQrClaims, 'userId' | 'ed25519Pk'>, nowMs?: number) => boolean;
  requests: FriendRequestItem[];
  blocked: BlockedUser[];
  /** In-memory only: peers rejected this session (cleared when the app restarts). */
  sessionBlocked: Record<string, true>;
  addFriendFromQr: (
    qrUri: string,
    myUserId: string,
    nowMs?: number
  ) => { ok: boolean; error?: string; friend?: FriendContact };
  sendFriendRequest: (
    claims: ProfileQrClaims,
    deliveredOverMesh: boolean,
    nowMs?: number
  ) => { ok: boolean; error?: string; request?: FriendRequestItem };
  receiveIncomingRequest: (claims: ProfileQrClaims, nowMs?: number) => boolean;
  acceptRequest: (userId: string, nowMs?: number) => FriendContact | null;
  declineRequest: (userId: string) => void;
  /** Decline an incoming request and block that peer until the app restarts. */
  rejectForSession: (userId: string) => void;
  isSessionBlocked: (userId: string) => boolean;
  removeFriend: (userId: string) => void;
  blockUser: (target: { userId: string; memberId?: number; displayName: string }, nowMs?: number) => void;
  unblockUser: (userId: string) => void;
  isBlocked: (userId: string, memberId?: number) => boolean;
  markRequestDelivered: (userId: string) => void;
  updateFriendLastSeen: (target: string | number, lastSeenMs?: number) => void;
  /** 1.2.1 (t511u/t512u): a friend's newer profile name (from a signed request/ack or a sealed DM). */
  updateFriendName: (userId: string, name: string) => boolean;
  /**
   * 1.4.0 / 11.9.0: a SIGNED packet (request / accept) from an existing friend carries their current x25519 key and member
   * id; take them when the signing key matches. Returns whether the x25519 key changed (their sessions must restart).
   */
  refreshFriendFromClaims: (claims: { userId: string; ed25519Pk: string; x25519Pk?: string; memberId: number }) => { changed: boolean; keyChanged: boolean };
  pruneExpiredRequests: (nowMs?: number) => void;
  /** A23: mark verified with the compared identity key; refused unless it is the friend's current key. */
  markFriendVerified: (userId: string, ed25519Hex: string, nowMs?: number) => boolean;
  clearFriendVerified: (userId: string) => void;
}

export const useFriendsStore = create<FriendsState>()(
  persist(
    (set, get) => ({
      friends: [],
      accountKeys: {},
      consentMeshInvitations: {},
      canUseIdentity: ({userId,ed25519Pk}, nowMs = Date.now()) => {
        const state = get();
        const key = ed25519Pk.toLowerCase();
        const owner = state.accountKeys[userId];
        const sameId = state.friends.filter(f => f.userId === userId);
        if ((owner && owner !== key) || sameId.some(f => f.ed25519PublicKeyHex && f.ed25519PublicKeyHex.toLowerCase() !== key) ||
            state.requests.some(r => r.userId === userId && r.expiresAtMs > nowMs && r.ed25519PublicKeyHex.toLowerCase() !== key)) return false;
        if (owner || sameId.some(f => f.ed25519PublicKeyHex)) return true;
        // Pre-upgrade orphaned threads without a known key are retained and stay unassociated.
        const chat = useFriendChatStore.getState();
        return !chat.chats[userId]?.length && !Object.values(chat.outbox).some(item => item.userId === userId);
      },
      requests: [],
      blocked: [],
      sessionBlocked: {},

      isBlocked: (userId, memberId) => {
        const { blocked } = get();
        return blocked.some(
          (b) => b.userId === userId || (memberId !== undefined && b.memberId === memberId)
        );
      },

      addFriendFromQr: (qrUri, myUserId, nowMs = Date.now()) => {
        const verified = verifyProfileQr(qrUri);
        if (!verified.valid || !verified.claims) {
          return { ok: false, error: verified.error ?? 'Invalid QR code' };
        }
        const claims = verified.claims;
        if (claims.userId === myUserId) {
          return { ok: false, error: 'Cannot add yourself as a friend' };
        }
        if (get().isBlocked(claims.userId, claims.memberId)) {
          return { ok: false, error: 'This user is blocked' };
        }

        if (!get().canUseIdentity(claims,nowMs)) return { ok:false, error:'This contact code belongs to a different or unconfirmed identity' };
        const friend: FriendContact = {
          userId: claims.userId,
          memberId: claims.memberId,
          displayName: claims.name,
          role: migrateRole(claims.role),
          ed25519PublicKeyHex: claims.ed25519Pk,
          ...(claims.x25519Pk ? { x25519PublicKey: claims.x25519Pk } : {}),
          addedAtMs: nowMs,
          // A QR can arrive remotely. Only actual peer contact updates lastSeenMs.
        };

        set((s) => {
          const existingIdx = s.friends.findIndex((f) => f.userId === friend.userId);
          const nextFriends = [...s.friends];
          if (existingIdx >= 0) {
            nextFriends[existingIdx] = { ...nextFriends[existingIdx]!, ...friend };
          } else {
            nextFriends.unshift(friend);
          }
          return {
            friends: nextFriends.slice(0, MAX_FRIENDS),
            accountKeys: {...s.accountKeys,[friend.userId]:friend.ed25519PublicKeyHex.toLowerCase()},
            requests: s.requests.filter((r) => r.userId !== friend.userId),
          };
        });

        return { ok: true, friend };
      },

      sendFriendRequest: (claims, deliveredOverMesh, nowMs = Date.now()) => {
        if (!get().canUseIdentity(claims,nowMs)) return { ok:false, error:'This contact code belongs to a different or unconfirmed identity' };
        if (get().isBlocked(claims.userId, claims.memberId)) {
          return { ok: false, error: 'User is blocked' };
        }
        if (get().friends.some((f) => f.userId === claims.userId)) {
          return { ok: false, error: 'Already in your friends list' };
        }
        const req: FriendRequestItem = {
          id: `req_${claims.userId}_${nowMs}`,
          direction: 'outgoing',
          userId: claims.userId,
          memberId: claims.memberId,
          displayName: claims.name,
          role: migrateRole(claims.role),
          ed25519PublicKeyHex: claims.ed25519Pk,
          ...(claims.x25519Pk ? { x25519PublicKey: claims.x25519Pk } : {}),
          createdAtMs: nowMs,
          expiresAtMs: nowMs + FRIEND_REQUEST_TTL_MS,
          deliveredOverMesh,
        };
        set((s) => {
          const filtered = s.requests.filter((r) => r.userId !== claims.userId);
          return { requests: [req, ...filtered].slice(0, MAX_REQUESTS) };
        });
        return { ok: true, request: req };
      },

      receiveIncomingRequest: (claims, nowMs = Date.now()) => {
        if (!get().canUseIdentity(claims,nowMs)) return false;
        // Silently drop requests from blocked users and session-rejected peers
        if (get().isBlocked(claims.userId, claims.memberId) || get().isSessionBlocked(claims.userId)) {
          return false;
        }
        if (get().friends.some((f) => f.userId === claims.userId)) {
          return false;
        }
        // If we already sent an outgoing request to them, mutual request auto-accepts!
        const outgoingMatch = get().requests.find(
          (r) => r.userId === claims.userId && r.direction === 'outgoing' && r.expiresAtMs > nowMs
        );
        if (outgoingMatch) {
          const friend: FriendContact = {
            userId: claims.userId,
            memberId: claims.memberId,
            displayName: claims.name,
            role: migrateRole(claims.role),
            ed25519PublicKeyHex: claims.ed25519Pk,
            ...(claims.x25519Pk ? { x25519PublicKey: claims.x25519Pk } : {}),
            addedAtMs: nowMs,
            lastSeenMs: nowMs,
          };
          set((s) => ({
            friends: [friend, ...s.friends.filter((f) => f.userId !== claims.userId)].slice(
              0,
              MAX_FRIENDS
            ),
            requests: s.requests.filter((r) => r.userId !== claims.userId),
            accountKeys: {...s.accountKeys,[friend.userId]:friend.ed25519PublicKeyHex.toLowerCase()},
          }));
          return true;
        }

        const req: FriendRequestItem = {
          id: `in_${claims.userId}_${nowMs}`,
          direction: 'incoming',
          userId: claims.userId,
          memberId: claims.memberId,
          displayName: claims.name,
          role: migrateRole(claims.role),
          ed25519PublicKeyHex: claims.ed25519Pk,
          ...(claims.x25519Pk ? { x25519PublicKey: claims.x25519Pk } : {}),
          createdAtMs: nowMs,
          expiresAtMs: nowMs + FRIEND_REQUEST_TTL_MS,
          deliveredOverMesh: true,
        };
        set((s) => ({
          requests: [req, ...s.requests.filter((r) => r.userId !== claims.userId)].slice(
            0,
            MAX_REQUESTS
          ),
        }));
        return true;
      },

      acceptRequest: (userId, nowMs = Date.now()) => {
        const req = get().requests.find((r) => r.userId === userId);
        if (!req || !get().canUseIdentity({userId,ed25519Pk:req.ed25519PublicKeyHex},nowMs)) return null;
        if (req.expiresAtMs <= nowMs) {
          set((s) => ({ requests: s.requests.filter((r) => r.userId !== userId) }));
          return null;
        }
        const friend: FriendContact = {
          userId: req.userId,
          memberId: req.memberId,
          displayName: req.displayName,
          role: req.role,
          ed25519PublicKeyHex: req.ed25519PublicKeyHex,
          ...(req.x25519PublicKey ? { x25519PublicKey: req.x25519PublicKey } : {}),
          addedAtMs: nowMs,
          lastSeenMs: nowMs,
        };
        set((s) => ({
          friends: [friend, ...s.friends.filter((f) => f.userId !== userId)].slice(0, MAX_FRIENDS),
          accountKeys: {...s.accountKeys,[userId]:friend.ed25519PublicKeyHex.toLowerCase()},
          requests: s.requests.filter((r) => r.userId !== userId),
        }));
        return friend;
      },

      declineRequest: (userId) => {
        set((s) => ({ requests: s.requests.filter((r) => r.userId !== userId) }));
      },

      rejectForSession: (userId) => {
        set((s) => ({
          requests: s.requests.filter((r) => r.userId !== userId),
          sessionBlocked: { ...s.sessionBlocked, [userId]: true },
        }));
      },

      isSessionBlocked: (userId) => Boolean(get().sessionBlocked[userId]),

      removeFriend: (userId) => {
        set((s) => {
          const key = s.friends.find(f => f.userId === userId)?.ed25519PublicKeyHex;
          return { friends:s.friends.filter(f => f.userId !== userId),
            ...(key ? {accountKeys:{...s.accountKeys,[userId]:key.toLowerCase()}} : {}) };
        });
      },

      blockUser: (target, nowMs = Date.now()) => {
        set((s) => ({
          friends: s.friends.filter((f) => f.userId !== target.userId),
          accountKeys: Object.fromEntries([...Object.entries(s.accountKeys), ...s.friends
            .filter(f => f.userId === target.userId && f.ed25519PublicKeyHex)
            .map(f => [f.userId,f.ed25519PublicKeyHex.toLowerCase()])]),
          requests: s.requests.filter((r) => r.userId !== target.userId),
          blocked: [
            {
              userId: target.userId,
              memberId: target.memberId,
              displayName: target.displayName,
              blockedAtMs: nowMs,
            },
            ...s.blocked.filter((b) => b.userId !== target.userId),
          ].slice(0, MAX_BLOCKED),
        }));
      },

      unblockUser: (userId) => {
        set((s) => ({ blocked: s.blocked.filter((b) => b.userId !== userId) }));
      },

      markRequestDelivered: (userId) => {
        set((s) => ({
          requests: s.requests.map((r) =>
            r.userId === userId ? { ...r, deliveredOverMesh: true } : r
          ),
        }));
      },

      updateFriendLastSeen: (target, lastSeenMs = Date.now()) => {
        // Legacy callers may supply a member number only when it identifies exactly one contact.
        const matches = typeof target === 'number' ? get().friends.filter(f => f.memberId === target) : [];
        const userId = typeof target === 'string' ? target : matches.length === 1 ? matches[0]!.userId : null;
        if (!userId) return;
        set((s) => ({
          friends: s.friends.map((f) => (f.userId === userId ? { ...f, lastSeenMs } : f)),
        }));
      },

      updateFriendName: (userId, name) => {
        const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!clean || /^(Member|Companion) #\d+$/.test(clean) || /^Guest-\d{4}$/.test(clean)) return false;
        const cur = get().friends.find((f) => f.userId === userId);
        if (!cur || cur.displayName === clean) return false;
        set((s) => ({ friends: s.friends.map((f) => (f.userId === userId ? { ...f, displayName: clean } : f)) }));
        return true;
      },

      refreshFriendFromClaims: (claims) => {
        const cur = get().friends.find((f) => f.userId === claims.userId);
        if (!cur || (cur.ed25519PublicKeyHex && cur.ed25519PublicKeyHex !== claims.ed25519Pk)) return { changed: false, keyChanged: false };
        const x = claims.x25519Pk && claims.x25519Pk !== cur.x25519PublicKey ? claims.x25519Pk : undefined;
        const m = Number.isInteger(claims.memberId) && claims.memberId > 0 && claims.memberId !== cur.memberId ? claims.memberId : undefined;
        if (x === undefined && m === undefined) return { changed: false, keyChanged: false };
        set((s) => ({ friends: s.friends.map((f) => (f.userId === claims.userId ? { ...f, ...(x ? { x25519PublicKey: x } : {}), ...(m ? { memberId: m } : {}) } : f)) }));
        return { changed: true, keyChanged: x !== undefined && cur.x25519PublicKey !== undefined };
      },

      markFriendVerified: (userId, ed25519Hex, nowMs = Date.now()) => {
        const cur = get().friends.find((f) => f.userId === userId);
        if (!cur || !cur.ed25519PublicKeyHex || !ed25519Hex || cur.ed25519PublicKeyHex.toLowerCase() !== ed25519Hex.toLowerCase()) return false;
        set((s) => ({
          friends: s.friends.map((f) => (f.userId === userId ? { ...f, verified: true, verifiedEd25519Hex: cur.ed25519PublicKeyHex, verifiedAtMs: nowMs } : f)),
        }));
        return true;
      },

      clearFriendVerified: (userId) => {
        set((s) => ({
          friends: s.friends.map((f) => {
            if (f.userId !== userId) return f;
            const { verified: _v, verifiedEd25519Hex: _k, verifiedAtMs: _t, ...rest } = f;
            return rest;
          }),
        }));
      },

      pruneExpiredRequests: (nowMs = Date.now()) => {
        set((s) => ({
          requests: s.requests.filter((r) => r.expiresAtMs > nowMs),
        }));
      },
    }),
    {
      name: 'umrah-friends-store-v10_2',
      storage: createJSONStorage(() => ({
        ...persistStateStorage,
        setItem: async (name, value) => {
          const rows = JSON.parse(value).state?.consentMeshInvitations;
          if (!consentMeshEnabled && (!rows || Object.keys(rows).length === 0)) {
            return persistStateStorage.setItem(name, value);
          }
          // Gate M2: never replace a stored record whose last read failed (the store may be holding defaults).
          if (!persistWriteAllowed(name)) return false;
          try {
            await secureSetEncryptedItem(name, value);
            return true;
          } catch {
            return false;
          }
        },
      })),
      partialize: (s) => ({
        friends: s.friends,
        accountKeys: s.accountKeys,
        consentMeshInvitations: s.consentMeshInvitations,
        requests: s.requests,
        blocked: s.blocked,
      }),
    }
  )
);

/** Incoming, unexpired direct chat / friend requests (for the Requests inbox). */
export function incomingDirectRequests(
  requests: FriendRequestItem[],
  nowMs = Date.now(),
): FriendRequestItem[] {
  return requests
    .filter((r) => r.direction === 'incoming' && r.expiresAtMs > nowMs)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useFriendsStore);
