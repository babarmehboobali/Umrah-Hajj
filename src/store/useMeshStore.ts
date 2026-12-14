import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import { secureGetEncryptedItem } from './secureKv';
import { rosterSyncBridge } from '@/engines/RosterSyncBridge';
import { setEmergencyActive } from '../ads/adsGate';
import { groupThreadId, resolveMessageGroupAndThread } from '@/mesh/ChatModel';
import { canApplyEdit, MAX_EDIT_TEXT_LEN, MAX_REACTION_LEN } from '@/mesh/ChatControl';
import { deleteModeFor, type DeleteMode } from '@/mesh/AdminDelete';
import { generateInviteCode, INVITE_CODE_TTL_MS } from '@/engines/GroupInvite';
import { clearPersistedRosterLog } from '@/engines/RosterIdentity';
import { clampHotelPatch } from '@/engines/hotelFieldLimits';
import type { HotelAnchor, MeshGroup, MeshMessage, PinnedAnchor, RadarPeer } from '@/types';

const STORAGE_KEY = 'umrah-mesh-store-v8';
/** The most groups this phone keeps (a restore never evicts a group to stay within it: IdentityBackup). */
export const MAX_GROUPS = 20;
/** A5 fix r4: the most left-group records kept (oldest dropped first). */
const MAX_LEFT_GROUPS = 500;

/**
 * A5 fix r4 (owner authorization 2026-12-07, defect 1: no restore resurrects revoked group access): this phone left or
 * deleted the group (MeshSession.removeGroupFromDevice). Persisted in the encrypted mesh store together with the removal
 * itself; an identity restore never brings such a group or its key back. Joining the group again (an explicit user
 * action: invite, QR) clears it.
 */
export interface LeftGroupRecord {
  atMs: number;
}
const MAX_MESSAGES = 800;
const MAX_TOMBSTONES = 200;
const MAX_DELETE_BARRIERS = MAX_MESSAGES;
// Cover the 48-hour group history cache and the extra 24-hour envelope clock window.
const DELETE_BARRIER_MS = 72 * 3600_000;

type DeleteBarrier = {
  groupId: string;
  id: string;
  thread?: string;
  expiresAt: number;
  acceptedDelete?: { commandId: string; by: number; at: number; to?: number };
};

type DeleteClaim = NonNullable<DeleteBarrier['acceptedDelete']> & { groupId: string; targetId: string };

function hasAcceptedDelete(barriers: Record<string, DeleteBarrier> | undefined, claim: DeleteClaim, now: number): boolean {
  return Object.values(barriers ?? {}).some(item => {
    const accepted = item.acceptedDelete;
    return item.groupId === claim.groupId && item.id === claim.targetId && item.expiresAt > now &&
      accepted?.commandId === claim.commandId && accepted.by === claim.by &&
      accepted.at === claim.at && accepted.to === claim.to;
  });
}

export function hasAppliedMeshDelete(claim: DeleteClaim, now: number): boolean {
  return hasAcceptedDelete(useMeshStore.getState().deleteBarriers, claim, now);
}

/** Check the encrypted snapshot. The compatibility plaintext fallback cannot authorize an ACK. */
export async function hasDurableMeshDelete(claim: DeleteClaim, now: number): Promise<boolean> {
  try {
    const raw = await secureGetEncryptedItem(STORAGE_KEY);
    return raw !== null && hasAcceptedDelete(JSON.parse(raw)?.state?.deleteBarriers, claim, now);
  } catch {
    return false;
  }
}

/** Enforce signed roster revocations when a verified roster is available. Legacy groups retain their existing pin policy. */
export function rosterAllowsGroupDelete(groupId: string, key: string | undefined): boolean {
  const roster = rosterSyncBridge.getRosterState(groupId);
  if (!roster || roster.ver === 0) return true;
  const role = key ? roster.members[key.toLowerCase()]?.role : undefined;
  return role === 'group_leader' || role === 'mutawwif';
}

function deleteBarrierKey(groupId: string | undefined, id: string, sender: number, to?: number): string {
  return JSON.stringify([groupId, id, sender, to]);
}

function pendingDeleteKey(groupId: string, id: string, by: number): string {
  return JSON.stringify([groupId, id, by]);
}

function saveDeleteBarrier(
  barriers: Record<string, DeleteBarrier>, message: MeshMessage, now: number, commandId?: string,
) {
  if (!message.groupId) return barriers;
  const key = deleteBarrierKey(message.groupId, message.id, message.senderId, message.toId);
  if ((barriers[key]?.expiresAt ?? 0) > now) return barriers;
  const active = Object.fromEntries(Object.entries(barriers).filter(([, value]) => value.expiresAt > now));
  if (Object.keys(active).length >= MAX_DELETE_BARRIERS) return null;
  const acceptedDelete = commandId && message.deletedById !== undefined && message.deletedAtMs !== undefined
    ? { commandId, by: message.deletedById, at: message.deletedAtMs, to: message.toId }
    : undefined;
  return { ...active, [key]: { groupId: message.groupId, id: message.id, thread: message.thread,
    expiresAt: now + DELETE_BARRIER_MS, acceptedDelete } };
}

/** t605u: a delete that arrived before its message (offline member, out-of-order relay) waits here and is applied on arrival. */
export interface MessageTombstone {
  by: number;
  at: number;
  /** The admin signature was verified when the delete arrived. */
  admin: boolean;
  adminKey?: string;
  commandId?: string;
  expiresAt?: number;
}

function targetOf(m: MeshMessage) {
  return { senderId: m.senderId, ts: m.timestampMs, groupId: m.groupId, toId: m.toId, type: m.type };
}

export type DeleteResult = 'applied' | 'pending' | 'rejected';

/** Replaces a message by its tombstone and wipes every piece of content (text, media refs, polls, reactions...). */
export function tombstoneMessage(m: MeshMessage, byId: number, deletedAtMs: number, mode: DeleteMode): MeshMessage {
  const cleaned: MeshMessage = { ...m, deletedForAll: true, deletedAtMs, deletedById: byId };
  if (mode === 'admin' && byId !== m.senderId) cleaned.deletedByAdmin = true;
  else delete cleaned.deletedByAdmin;
  delete cleaned.text;
  delete cleaned.opusUri;
  delete cleaned.opusBase64;
  delete cleaned.voiceUri;
  delete cleaned.imageUri;
  delete cleaned.location;
  delete cleaned.contact;
  delete cleaned.file;
  delete cleaned.reactions;
  delete cleaned.poll;
  delete cleaned.viewOnce;
  delete cleaned.live;
  delete cleaned.sticker;
  delete cleaned.bulk;
  delete cleaned.mentions;
  delete cleaned.replyTo;
  delete cleaned.editedAtMs;
  return cleaned;
}

export interface GroupPatch {
  groupName?: string;
  photoUri?: string;
  description?: string;
  admins?: number[];
  inviteCode?: string;
  inviteCodeExpiresMs?: number;
  invitePayload?: string;
  groupKeyBase64?: string;
  groupHashHex?: string;
}

/** Pure migration helper: upgrades v10.2 single-group persisted payload into v10.3 `groups[]` + `activeGroupId`. */
export function migrateMeshPersistedState(
  raw: Partial<{
    group: MeshGroup | null;
    groups: MeshGroup[];
    activeGroupId: string | null;
    messages: MeshMessage[];
    anchors: PinnedAnchor[];
    activeWayfinderPinId: string | null;
  }>,
  defaultAdminId?: number
): {
  groups: MeshGroup[];
  activeGroupId: string | null;
  group: MeshGroup | null;
  messages: MeshMessage[];
  anchors: PinnedAnchor[];
  activeWayfinderPinId: string | null;
} {
  let groups: MeshGroup[] = Array.isArray(raw.groups) ? [...raw.groups] : [];
  if (groups.length === 0 && raw.group) {
    const legacy = { ...raw.group };
    if ((!legacy.admins || legacy.admins.length === 0) && defaultAdminId && defaultAdminId > 0) {
      legacy.admins = [defaultAdminId];
    }
    if (!legacy.inviteCode) {
      legacy.inviteCode = generateInviteCode(legacy.groupId);
      legacy.inviteCodeExpiresMs = Date.now() + INVITE_CODE_TTL_MS;
    }
    groups = [legacy];
  }

  let activeGroupId: string | null = raw.activeGroupId ?? raw.group?.groupId ?? groups[0]?.groupId ?? null;
  if (activeGroupId && !groups.some((g) => g.groupId === activeGroupId)) {
    activeGroupId = groups[0]?.groupId ?? null;
  }

  const activeGroup = groups.find((g) => g.groupId === activeGroupId) ?? null;
  const fallbackGid = activeGroup?.groupId ?? groups[0]?.groupId;

  const messages = Array.isArray(raw.messages)
    ? raw.messages.map((m) => {
        if (m.id === 'welcome-sys' && !m.groupId) return m;
        const resolved = resolveMessageGroupAndThread(m, fallbackGid);
        return {
          ...m,
          groupId: resolved.groupId,
          thread: resolved.thread,
        };
      })
    : [];

  return {
    groups,
    activeGroupId,
    group: activeGroup,
    messages,
    anchors: Array.isArray(raw.anchors) ? raw.anchors : [],
    activeWayfinderPinId: raw.activeWayfinderPinId ?? null,
  };
}

export function isUserGroupAdmin(group: MeshGroup | null | undefined, memberId: number): boolean {
  if (!group) return false;
  if (!group.admins || group.admins.length === 0) return true; // legacy group without explicit admins
  return group.admins.includes(memberId);
}

interface MeshState {
  /** All groups on this phone */
  groups: MeshGroup[];
  /** Currently radio-active group id */
  activeGroupId: string | null;
  /** Convenience mirror of the active group (`groups.find(g => g.groupId === activeGroupId) ?? null`) */
  group: MeshGroup | null;
  meshActive: boolean;
  isSosActive: boolean;
  peers: Record<number, RadarPeer>;
  messages: MeshMessage[];
  tombstones: Record<string, MessageTombstone>;
  /** A5 fix r4: groups this phone left or deleted (see LeftGroupRecord). */
  leftGroups: Record<string, LeftGroupRecord>;
  deleteBarriers: Record<string, DeleteBarrier>;
  anchors: PinnedAnchor[];
  activeWayfinderPinId: string | null;
  groupCapHit: boolean;

  /** Adds or updates a group in `groups[]` and makes it the active group. */
  setGroup: (group: MeshGroup, creatorMemberId?: number) => void;
  /** Adds or updates a group in `groups[]` without necessarily changing `activeGroupId` unless `activate` is true. */
  upsertGroup: (group: MeshGroup, activate?: boolean) => void;
  /** Switches active group in store state (call `switchActiveGroup` in MeshSession to also retune radio). */
  selectActiveGroup: (groupId: string) => MeshGroup | null;
  /** Updates metadata/admins/invite on any stored group. */
  updateGroupMeta: (groupId: string, patch: GroupPatch) => void;
  /** Promotes or demotes an admin; refuses to remove the last remaining admin. */
  setGroupAdmin: (groupId: string, memberId: number, makeAdmin: boolean) => boolean;
  /**
   * A5 r6 final correction: a group restored from a backup becomes active after authenticated roster evidence (see
   * engines/RestoredGroupVerification). Only a 'pending' group changes; returns true when it did.
   */
  markRestoredGroupVerified: (groupId: string, evidence: { type: string; actor: string; ver: number; ts: number }, now: number) => boolean;
  /** Removes a group from `groups[]` and purges its local messages; selects next group if needed. */
  removeGroupLocal: (groupId: string, fallbackNextAdminId?: number) => MeshGroup | null;

  updateHotel: (hotel: Partial<HotelAnchor>) => void;
  setMeshActive: (active: boolean) => void;
  setSosActive: (active: boolean) => void;
  upsertPeer: (peer: RadarPeer) => void;
  setGroupCapHit: (v: boolean) => void;
  renamePeer: (memberId: number, displayName: string, role?: RadarPeer['role']) => void;
  removePeer: (memberId: number) => void;
  /** v11.5.0 / v1.1.0: radio stopped → nobody is on the radar any more. */
  clearPeers: () => void;
  addMessage: (msg: MeshMessage) => void;
  isDeletedMessage: (id: string, groupId: string | undefined, sender: number, to?: number) => boolean;
  /** v10.2: delete for me (local only). */
  deleteMessage: (id: string) => void;
  /** v10.2: attach an on-device caption (speech-to-text) or typed caption to a voice message. */
  setCaption: (id: string, caption: string, auto?: boolean) => void;
  updateMessage: (id: string, patch: Partial<MeshMessage>) => void;
  /** v11.2: edit message text if the sender matches, within the 15-minute window, and it is not a tombstone. */
  editMessage: (id: string, senderId: number, text: string, editedAtMs: number) => void;
  /**
   * v11.2 + t605u: tombstone a message for everyone. Allowed for the sender (24 h window) or - with `adminVerified`
   * (the Ed25519 admin signature was checked by the caller) - for an explicit admin of the message's group on any group
   * message. When the message is not on this phone yet the delete is remembered and applied the moment it arrives.
   */
  deleteMessageForEveryone: (id: string, byId: number, deletedAtMs: number, opts?: { adminVerified?: boolean; groupId?: string; adminKey?: string; commandId?: string; to?: number }) => DeleteResult;
  /** v11.2: set or remove a member's emoji reaction on a message. */
  toggleReaction: (id: string, memberId: number, emoji: string, remove?: boolean) => void;
  /**
   * Applies a received reaction control exactly as sent: `remove` clears this member's reaction, otherwise `emoji` is
   * set. Idempotent, so a duplicate that arrives after a restart (when the in-memory dedup caches are empty) cannot
   * toggle the reaction off a second time. The local sender keeps using `toggleReaction`.
   */
  setReaction: (id: string, memberId: number, emoji: string, remove: boolean) => void;
  /** v11.2: star/unstar a message locally. */
  toggleStar: (id: string) => void;
  /** v11.2: purge disappearing messages whose expiresAtMs <= now. */
  purgeExpiredMessages: (now: number) => void;
  addAnchor: (anchor: PinnedAnchor) => void;
  removeAnchor: (id: string) => void;
  setActiveWayfinderPin: (id: string | null) => void;
}

function withoutLeft(left: Record<string, LeftGroupRecord> | undefined, groupId: string): Record<string, LeftGroupRecord> {
  if (!left || !(groupId in left)) return left ?? {};
  const { [groupId]: _gone, ...rest } = left;
  return rest;
}

function withLeft(left: Record<string, LeftGroupRecord> | undefined, groupId: string): Record<string, LeftGroupRecord> {
  const next: Record<string, LeftGroupRecord> = { ...(left ?? {}), [groupId]: { atMs: Date.now() } };
  const ids = Object.keys(next);
  if (ids.length > MAX_LEFT_GROUPS) {
    ids.sort((a, b) => next[a]!.atMs - next[b]!.atMs);
    for (const id of ids.slice(0, ids.length - MAX_LEFT_GROUPS)) if (id !== groupId) delete next[id];
  }
  return next;
}

function normalizeGroupRecord(incoming: MeshGroup, existing?: MeshGroup, creatorMemberId?: number): MeshGroup {
  const admins =
    incoming.admins && incoming.admins.length > 0
      ? Array.from(new Set(incoming.admins))
      : existing?.admins && existing.admins.length > 0
        ? existing.admins
        : creatorMemberId && creatorMemberId > 0
          ? [creatorMemberId]
          : [];

  const merged: MeshGroup = {
    ...existing,
    ...incoming,
    admins,
    inviteCode: incoming.inviteCode ?? existing?.inviteCode ?? generateInviteCode(incoming.groupId),
    inviteCodeExpiresMs:
      incoming.inviteCodeExpiresMs ?? existing?.inviteCodeExpiresMs ?? Date.now() + INVITE_CODE_TTL_MS,
    // v11.2.0: the FIRST way this phone joined wins (re-scanning a QR later does not rewrite history).
    joinMethod: existing?.joinMethod ?? incoming.joinMethod,
    joinedAtMs: existing?.joinMethod ? existing.joinedAtMs : incoming.joinedAtMs,
  };
  // A5 r6 final correction: a restored group's verification state is changed only by markRestoredGroupVerified (with
  // authenticated evidence); re-upserting the record (invite re-scan, metadata) never clears or sets it.
  const { restoreVerification: _incomingVerification, ...rest } = merged;
  const verification = existing ? existing.restoreVerification : incoming.restoreVerification;
  return verification === undefined ? rest : { ...rest, restoreVerification: verification };
}

export const useMeshStore = create<MeshState>()(
  persist(
    (set, get) => ({
      groups: [],
      activeGroupId: null,
      group: null,
      meshActive: false,
      isSosActive: false,
      peers: {},
      messages: [
        {
          id: 'welcome-sys',
          senderId: 0,
          senderName: 'App',
          type: 'system',
          text: 'Walkie-talkie and messages work phone-to-phone with no SIM or mobile data. Create or join a group, then hold the button to talk.',
          timestampMs: Date.now(),
          hopCount: 0,
          verifiedSignature: true,
        },
      ],
      tombstones: {},
      leftGroups: {},
      deleteBarriers: {},
      anchors: [
        {
          id: 'init-gate-79',
          kind: 'gate',
          label: 'King Fahd Gate 79 (Meeting Point)',
          gateId: 79,
          floor: 'G',
          coord: { lat: 21.42188, lng: 39.82448 },
          pinnedBy: 'Leader',
          timestampMs: Date.now(),
        },
      ],
      activeWayfinderPinId: 'init-gate-79',
      groupCapHit: false,

      setGroup: (incoming, creatorMemberId) =>
        set((s) => {
          const existing = s.groups.find((g) => g.groupId === incoming.groupId);
          const normalized = normalizeGroupRecord(incoming, existing, creatorMemberId);
          const others = s.groups.filter((g) => g.groupId !== normalized.groupId);
          const groups = [normalized, ...others].slice(0, MAX_GROUPS);
          return {
            groups,
            activeGroupId: normalized.groupId,
            group: normalized,
            leftGroups: withoutLeft(s.leftGroups, normalized.groupId),
          };
        }),

      upsertGroup: (incoming, activate = false) =>
        set((s) => {
          const existing = s.groups.find((g) => g.groupId === incoming.groupId);
          const normalized = normalizeGroupRecord(incoming, existing);
          const others = s.groups.filter((g) => g.groupId !== normalized.groupId);
          const groups = [normalized, ...others].slice(0, MAX_GROUPS);
          const activeGroupId = activate || !s.activeGroupId ? normalized.groupId : s.activeGroupId;
          const group = groups.find((g) => g.groupId === activeGroupId) ?? normalized;
          return { groups, activeGroupId, group, leftGroups: withoutLeft(s.leftGroups, normalized.groupId) };
        }),

      selectActiveGroup: (groupId) => {
        const target = get().groups.find((g) => g.groupId === groupId) ?? null;
        if (!target) return null;
        set({
          activeGroupId: target.groupId,
          group: target,
          peers: {},
          groupCapHit: false,
        });
        return target;
      },

      updateGroupMeta: (groupId, patch) =>
        set((s) => {
          const groups = s.groups.map((g) => (g.groupId === groupId ? { ...g, ...patch } : g));
          const group = groups.find((g) => g.groupId === s.activeGroupId) ?? null;
          return { groups, group };
        }),

      markRestoredGroupVerified: (groupId, evidence, now) => {
        const target = get().groups.find((g) => g.groupId === groupId);
        const v = target?.restoreVerification;
        if (!target || !v || v.state !== 'pending') return false;
        const next = { ...target, restoreVerification: { state: 'verified' as const, restoredAtMs: v.restoredAtMs, verifiedAtMs: now, evidence } };
        set((s) => ({
          groups: s.groups.map((g) => (g.groupId === groupId ? next : g)),
          group: s.group?.groupId === groupId ? next : s.group,
        }));
        return true;
      },

      setGroupAdmin: (groupId, memberId, makeAdmin) => {
        const target = get().groups.find((g) => g.groupId === groupId);
        if (!target) return false;
        const current = Array.from(new Set(target.admins ?? []));
        let next: number[];
        if (makeAdmin) {
          next = current.includes(memberId) ? current : [...current, memberId];
        } else {
          if (current.length <= 1 && current.includes(memberId)) {
            return false; // Cannot demote the last admin
          }
          next = current.filter((id) => id !== memberId);
        }
        get().updateGroupMeta(groupId, { admins: next });
        return true;
      },

      removeGroupLocal: (groupId, fallbackNextAdminId) => {
        const s = get();
        const remaining = s.groups.filter((g) => g.groupId !== groupId);
        const nextActive =
          s.activeGroupId === groupId ? (remaining[0] ?? null) : (remaining.find((g) => g.groupId === s.activeGroupId) ?? remaining[0] ?? null);

        // If the departing user was the last admin on this group and another member remains locally, promote longest-standing
        const updatedRemaining = remaining.map((g) => {
          if (g.groupId === groupId && fallbackNextAdminId && (!g.admins || g.admins.length === 0)) {
            return { ...g, admins: [fallbackNextAdminId] };
          }
          return g;
        });

        const messages = s.messages.filter((m) => {
          if (m.groupId === groupId) return false;
          if (m.thread === groupThreadId(groupId) || m.thread?.startsWith(`${groupThreadId(groupId)}:`)) return false;
          return true;
        });

        set({
          groups: updatedRemaining,
          activeGroupId: nextActive?.groupId ?? null,
          group: nextActive,
          peers: s.activeGroupId === groupId ? {} : s.peers,
          isSosActive: s.activeGroupId === groupId ? false : s.isSosActive,
          groupCapHit: false,
          messages,
          leftGroups: withLeft(s.leftGroups, groupId),
        });
        void clearPersistedRosterLog(groupId);
        return nextActive;
      },

      updateHotel: (patch) =>
        set((s) => {
          if (!s.group) return s;
          // Round 2 (A24): stored hotel text never exceeds the input limits / invite caps.
          const updated = { ...s.group, hotel: { ...s.group.hotel, ...clampHotelPatch(patch) } };
          const groups = s.groups.map((g) => (g.groupId === updated.groupId ? updated : g));
          return { group: updated, groups };
        }),

      setMeshActive: (meshActive) => set({ meshActive }),
      setSosActive: (isSosActive) => {
        setEmergencyActive(isSosActive || Object.values(get().peers).some((p) => p.isSos));
        set({ isSosActive });
      },
      upsertPeer: (peer) =>
        set((s) => ({
          peers: {
            ...s.peers,
            [peer.memberId]: {
              ...peer,
              displayName: s.peers[peer.memberId]?.displayName || peer.displayName,
              role: s.peers[peer.memberId]?.role || peer.role,
            },
          },
        })),
      setGroupCapHit: (groupCapHit) => set({ groupCapHit }),
      renamePeer: (memberId, displayName, role) =>
        set((s) => {
          const cur = s.peers[memberId];
          if (!cur) return s;
          return { peers: { ...s.peers, [memberId]: { ...cur, displayName, role: role ?? cur.role } } };
        }),
      clearPeers: () => set({ peers: {} }),
      removePeer: (memberId) =>
        set((s) => {
          const next = { ...s.peers };
          delete next[memberId];
          return { peers: next };
        }),
      // v10.2+: media lives in files (opusUri / imageUri); tag every message with groupId & normalized thread.
      isDeletedMessage: (id, groupId, sender, to) => {
        const s = get();
        return (s.deleteBarriers[deleteBarrierKey(groupId, id, sender, to)]?.expiresAt ?? 0) > Date.now() ||
          s.messages.some((m) => m.deletedForAll && m.id === id && m.groupId === groupId && m.senderId === sender && m.toId === to);
      },
      addMessage: (msg) =>
        set((s) => {
          if (s.messages.some((m) => m.id === msg.id)) return s;
          const resolved = resolveMessageGroupAndThread(msg, s.activeGroupId);
          const clean: MeshMessage = {
            ...msg,
            groupId: resolved.groupId,
            thread: resolved.thread,
            receivedMs: msg.receivedMs ?? Date.now(),
          };
          if (s.isDeletedMessage(clean.id, clean.groupId, clean.senderId, clean.toId)) return s;
          const now = Date.now();
          if (clean.replyTo) {
            const id = clean.replyTo.id;
            if (s.messages.some((m) => m.id === id && m.groupId === clean.groupId && m.thread === clean.thread && m.deletedForAll) ||
                Object.values(s.deleteBarriers).some((item) =>
                  item.id === id && item.groupId === clean.groupId && item.thread === clean.thread && item.expiresAt > now)) {
              clean.replyTo = { ...clean.replyTo, preview: '' };
            }
          }
          if (clean.opusUri) delete clean.opusBase64;
          if (clean.groupId && clean.toId === undefined) {
            const group = s.groups.find((item) => item.groupId === clean.groupId);
            for (const [key, pending] of Object.entries(s.tombstones)) {
              if (key !== pendingDeleteKey(clean.groupId, clean.id, pending.by) ||
                  (pending.expiresAt ?? 0) <= now) continue;
              if (pending.admin && !rosterAllowsGroupDelete(clean.groupId, pending.adminKey)) continue;
              const mode = deleteModeFor(targetOf(clean), pending.by, pending.at, group, pending.admin);
              if (!mode) continue;
              const deleted = tombstoneMessage(clean, pending.by, pending.at, mode);
              const messages = [deleted, ...s.messages].slice(0, MAX_MESSAGES);
              const deleteBarriers = saveDeleteBarrier(s.deleteBarriers, deleted, now, pending.commandId);
              if (!deleteBarriers) return { messages }; // Pending entry keeps protecting this group and target.
              const tombstones = { ...s.tombstones };
              delete tombstones[key];
              return { messages, tombstones, deleteBarriers };
            }
          }
          return { messages: [clean, ...s.messages].slice(0, MAX_MESSAGES) };
        }),
      deleteMessage: (id) => set((s) => {
        const target = s.messages.find((m) => m.id === id);
        const deleteBarriers = target?.deletedForAll
          ? saveDeleteBarrier(s.deleteBarriers, target, Date.now())
          : s.deleteBarriers;
        return deleteBarriers ? { messages: s.messages.filter((m) => m.id !== id), deleteBarriers } : s;
      }),
      // §99 step 3, A22: `auto` marks a speech-to-text caption (labelled in the bubble); a typed caption clears it. A message
      // deleted for everyone is never changed (review r2 P1).
      setCaption: (id, caption, auto) =>
        set((s) => ({ messages: s.messages.map((m) => (m.id === id && !m.deletedForAll ? { ...m, text: caption, captionAuto: auto === true } : m)) })),
      updateMessage: (id, patch) =>
        set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
      editMessage: (id, senderId, text, editedAtMs) =>
        set((s) => ({
          messages: s.messages.map((m) => {
            if (m.id !== id || m.deletedForAll) return m;
            if (!canApplyEdit({ senderId: m.senderId, ts: m.timestampMs }, senderId, editedAtMs)) return m;
            return { ...m, text: text.slice(0, MAX_EDIT_TEXT_LEN), editedAtMs };
          }),
        })),
      deleteMessageForEveryone: (id, byId, deletedAtMs, opts) => {
        let result: DeleteResult = 'rejected';
        const adminOk = opts?.adminVerified === true;
        set((s) => {
          const m = s.messages.find((x) => x.id === id && (!opts?.groupId || x.groupId === opts.groupId));
          const groupId = opts?.groupId ?? m?.groupId ?? s.activeGroupId;
          const now = Date.now();
          if (opts?.commandId && groupId && hasAcceptedDelete(s.deleteBarriers, {
            groupId, targetId: id, commandId: opts.commandId, by: byId, at: deletedAtMs, to: opts.to,
          }, now)) {
            // Zustand still retries this snapshot write if an earlier persistence attempt failed.
            result = 'applied';
            return s;
          }
          if (!m) {
            if (!groupId || !Number.isInteger(byId) || byId <= 0 || !Number.isFinite(deletedAtMs)) return s;
            const key = pendingDeleteKey(groupId, id, byId);
            const pending = s.tombstones[key];
            if (pending && (pending.expiresAt ?? 0) > now && (pending.admin || !adminOk)) {
              result = 'pending';
              return s;
            }
            // Pre-upgrade entries lack a verified group and are never applied.
            const tombstones = Object.fromEntries(Object.entries(s.tombstones)
              .filter(([, item]) => (item.expiresAt ?? 0) > now));
            if (!tombstones[key] && Object.keys(tombstones).length >= MAX_TOMBSTONES) return s;
            result = 'pending';
            return { tombstones: { ...tombstones, [key]: { by: byId, at: deletedAtMs, admin: adminOk,
              adminKey: opts?.adminKey, commandId: opts?.commandId, expiresAt: now + DELETE_BARRIER_MS } } };
          }
          if (m.deletedForAll) {
            result = 'applied';
            return s;
          }
          const g = s.groups.find((x) => x.groupId === groupId);
          const mode = deleteModeFor(targetOf(m), byId, deletedAtMs, g, adminOk);
          if (!mode) return s;
          const deleted = tombstoneMessage(m, byId, deletedAtMs, mode);
          const deleteBarriers = saveDeleteBarrier(s.deleteBarriers, deleted, now, opts?.commandId);
          if (!deleteBarriers) return s;
          result = 'applied';
          return {
            deleteBarriers,
            messages: s.messages.map((x) => {
              if (x.id === id) return deleted;
              // A quote of the deleted message must not keep its text either.
              if (x.replyTo?.id === id && x.groupId === m.groupId && x.thread === m.thread) {
                return { ...x, replyTo: { ...x.replyTo, preview: '' } };
              }
              return x;
            }),
          };
        });
        return result;
      },
      toggleReaction: (id, memberId, emoji, remove) =>
        set((s) => ({
          messages: s.messages.map((m) => {
            if (m.id !== id || m.deletedForAll) return m;
            const em = emoji.trim().slice(0, MAX_REACTION_LEN);
            if (!em) return m;
            const nextReactions: Record<number, string> = { ...(m.reactions ?? {}) };
            if (remove || nextReactions[memberId] === em) delete nextReactions[memberId];
            else nextReactions[memberId] = em;
            return { ...m, reactions: Object.keys(nextReactions).length > 0 ? nextReactions : undefined };
          }),
        })),
      setReaction: (id, memberId, emoji, remove) =>
        set((s) => ({
          messages: s.messages.map((m) => {
            if (m.id !== id || m.deletedForAll) return m;
            const em = emoji.trim().slice(0, MAX_REACTION_LEN);
            if (!em) return m;
            const current = m.reactions?.[memberId];
            if (remove ? current === undefined : current === em) return m;
            const nextReactions: Record<number, string> = { ...(m.reactions ?? {}) };
            if (remove) delete nextReactions[memberId];
            else nextReactions[memberId] = em;
            return { ...m, reactions: Object.keys(nextReactions).length > 0 ? nextReactions : undefined };
          }),
        })),
      toggleStar: (id) =>
        set((s) => ({
          messages: s.messages.map((m) => (m.id === id ? { ...m, starred: !m.starred } : m)),
        })),
      purgeExpiredMessages: (now) =>
        set((s) => {
          const hasExpired = s.messages.some((m) => m.expiresAtMs !== undefined && now >= m.expiresAtMs);
          if (!hasExpired) return s;
          return { messages: s.messages.filter((m) => m.expiresAtMs === undefined || now < m.expiresAtMs) };
        }),
      // v10.1: up to 50 saved places (free)
      addAnchor: (anchor) =>
        set((s) => ({
          anchors: [anchor, ...s.anchors.filter((a) => a.id !== anchor.id)].slice(0, 50),
          activeWayfinderPinId: anchor.id,
        })),
      removeAnchor: (id) =>
        set((s) => {
          const remaining = s.anchors.filter((a) => a.id !== id);
          return {
            anchors: remaining,
            activeWayfinderPinId: s.activeWayfinderPinId === id ? (remaining[0]?.id ?? null) : s.activeWayfinderPinId,
          };
        }),
      setActiveWayfinderPin: (activeWayfinderPinId) => set({ activeWayfinderPinId }),
    }),
    {
      name: STORAGE_KEY,
      version: 2,
      storage: createJSONStorage(() => persistStateStorage),
      migrate: (persistedState: unknown) => {
        const raw = (persistedState ?? {}) as Record<string, unknown>;
        return migrateMeshPersistedState(raw);
      },
      partialize: (s) => ({
        groups: s.groups,
        activeGroupId: s.activeGroupId,
        group: s.group,
        messages: s.messages,
        tombstones: s.tombstones,
        leftGroups: s.leftGroups,
        deleteBarriers: s.deleteBarriers,
        anchors: s.anchors,
        activeWayfinderPinId: s.activeWayfinderPinId,
      }),
    }
  )
);

/**
 * G-R1: true once a group message with this id is in the persisted (encrypted) mesh snapshot, read back from storage.
 * The group ACK waits for this, as the private lane's receipt waits for hasDurableFriendDelivery. Storage writes are
 * serialized per key (secureKv), so a read after the store update sees that update's write.
 */
export async function hasDurableMeshMessage(id: string): Promise<boolean> {
  try {
    const raw = await persistStateStorage.getItem(useMeshStore.persist.getOptions().name!);
    const saved = typeof raw === 'string' ? JSON.parse(raw)?.state : null;
    return Array.isArray(saved?.messages) && saved.messages.some((m: { id?: unknown } | null) => m?.id === id);
  } catch {
    return false;
  }
}

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useMeshStore);
