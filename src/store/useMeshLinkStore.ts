import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import {
  addLateMember,
  applyAck,
  enqueue,
  markSent,
  pruneOutbox,
  removeItem,
  SOS_CANCEL_KEEP_MS,
  upsertMember,
  type DeliveryRecord,
  type MemberInfo,
  type OutboxItem,
  type SosPayload,
} from '@/mesh/MeshProtocol';
import type { BridgeStats } from '@/mesh/InternetBridge';

import type { GuardianRecord } from '@/features/guardian/GuardianProtocol';

export const MESH_LINK_STORAGE_KEY = 'umrah-mesh-links-v10_1';

export interface IncomingSos extends SosPayload {
  receivedMs: number;
  /** B3.4 task D: the sender's time of the newest repeat ('last update'); older alerts have none (receivedMs). */
  updatedMs?: number;
  hops: number;
  dismissed: boolean;
}

/** B3.4 task D: a cancelled SOS, remembered (persisted) so a replayed SOS frame never re-opens its alert. */
export interface CancelledSos {
  memberId: number;
  atMs: number;
  /**
   * B3.4 S1 review: false while this phone has not seen the SOS this cancel is for (a cancel for a made-up id stays
   * false). Such entries are evicted first. Absent (saved by an older build) counts as seen, so it is kept longest.
   */
  heard?: boolean;
}

const MAX_CANCELLED_SOS = 200;

/** B3.4 S1: the key a remembered SOS cancel is stored under (its sender and the SOS id, never the id alone). */
export function sosCancelKey(memberId: number, id: string): string {
  return `${memberId}:${id}`;
}

/**
 * B3.4 S1 review: which remembered cancels to drop when there are more than MAX_CANCELLED_SOS. Any group-key holder can
 * send cancels for made-up ids, so a plain oldest-first cut let a flood evict the SOS sender's genuine cancel (and a
 * later backlog replay reopen the SOS). Cancels for an SOS this phone never saw go first, always from the sender
 * holding the most of them (oldest first); the cancel of an SOS this phone saw goes last (oldest first).
 */
function capCancelledSos(m: Record<string, CancelledSos>): void {
  const keys = Object.keys(m);
  let excess = keys.length - MAX_CANCELLED_SOS;
  if (excess <= 0) return;
  const unheard = new Map<number, string[]>();
  const heard: string[] = [];
  for (const k of keys) {
    const v = m[k]!;
    if (v.heard === false) {
      const list = unheard.get(v.memberId) ?? [];
      list.push(k);
      unheard.set(v.memberId, list);
    } else {
      heard.push(k);
    }
  }
  for (const list of unheard.values()) list.sort((a, b) => m[a]!.atMs - m[b]!.atMs);
  while (excess > 0 && unheard.size > 0) {
    let pick: number | null = null;
    for (const [member, list] of unheard) {
      if (pick === null) {
        pick = member;
        continue;
      }
      const best = unheard.get(pick)!;
      if (list.length > best.length || (list.length === best.length && m[list[0]!]!.atMs < m[best[0]!]!.atMs)) pick = member;
    }
    const list = unheard.get(pick!)!;
    delete m[list.shift()!];
    if (list.length === 0) unheard.delete(pick!);
    excess -= 1;
  }
  if (excess <= 0) return;
  heard.sort((a, b) => m[a]!.atMs - m[b]!.atMs);
  for (const k of heard.slice(0, excess)) delete m[k];
}

function validCancel(v: unknown): v is CancelledSos {
  return !!v && typeof v === 'object' && typeof (v as CancelledSos).memberId === 'number' && typeof (v as CancelledSos).atMs === 'number';
}

/**
 * B3.4 S1: entries saved by an older build were keyed by the SOS id alone (value names the sender). They move to
 * 'memberId:id', so after the upgrade they apply only to that sender's SOS. Entries already keyed 'memberId:id' stay.
 */
export function migrateCancelledSos(m: Record<string, CancelledSos> | undefined | null): Record<string, CancelledSos> {
  const out: Record<string, CancelledSos> = {};
  if (!m || typeof m !== 'object') return out;
  for (const [k, v] of Object.entries(m)) {
    if (!validCancel(v)) continue;
    const prefix = `${v.memberId}:`;
    const key = k.startsWith(prefix) ? k : sosCancelKey(v.memberId, k);
    const prev = out[key];
    out[key] = prev && prev.atMs >= v.atMs ? prev : v;
  }
  return out;
}

/** Whether `memberId` cancelled their SOS `id` (an older id-only entry counts only for its own sender). */
function sosCancelledIn(m: Record<string, CancelledSos> | undefined, id: string, memberId: number): boolean {
  if (!m) return false;
  if (m[sosCancelKey(memberId, id)]?.memberId === memberId) return true;
  const legacy = m[id];
  return validCancel(legacy) && legacy.memberId === memberId;
}

export interface MySos {
  id: string;
  startedMs: number;
  seq: number;
}

export interface PingRun {
  id: string;
  sentMs: number;
  /** memberId → round-trip ms */
  acks: Record<number, number>;
  links: number;
}

interface MeshLinkState {
  members: Record<number, MemberInfo>;
  /**
   * B3.4 task D: the member lists of the groups that are not open, kept when another group is opened and restored when
   * it is opened again. Before, opening another group wiped the list, so a message sent after coming back waited only
   * for the members heard again and was dropped as 'fully acknowledged' without ever reaching the others.
   */
  membersByGroup: Record<string, Record<number, MemberInfo>>;
  /** Outbox of the radio-active group (`outboxGroupId`); every sender and the retry loop read this one. */
  outbox: OutboxItem[];
  guardianRecords: GuardianRecord[];
  /** Stage 1: which group `outbox` belongs to (null = saved by an older build: the group that was active). */
  outboxGroupId: string | null;
  /** Stage 1: queued, unacknowledged messages of the other groups, sent again when that group is opened. */
  outboxByGroup: Record<string, OutboxItem[]>;
  deliveries: Record<string, DeliveryRecord>;
  /** Review t386u: which routes (LinkRouter ids) actually carried each own message — 'mesh' only if a phone link took it. */
  routesByMsg: Record<string, string[]>;
  noteRoutes: (msgId: string, routes: readonly string[], now: number) => void;
  mySos: MySos | null;
  incomingSos: Record<string, IncomingSos>;
  /** B3.4 task D / S1: 'memberId:sosId' -> who cancelled it and when (only the SOS's own sender can cancel it). */
  cancelledSos: Record<string, CancelledSos>;
  radioErrors: Record<string, string>;
  lastPing: PingRun | null;
  /** v11.2 community relay: encrypted frames relayed for other groups in this session. */
  foreignRelayedCount: number;
  bridgeStats: BridgeStats | null;
  heardMember: (info: Partial<Omit<MemberInfo, 'phone' | 'med'>> & { memberId: number; lastHeardMs: number; phone?: string | null; med?: string | null }) => boolean;
  enqueueOutbox: (item: OutboxItem) => void;
  markOutboxSent: (msgId: string, now: number, links: number) => void;
  ack: (msgId: string, from: number, now: number) => boolean;
  pruneOutbox: (now: number) => void;
  removeOutbox: (msgId: string) => void;
  setMySos: (s: MySos | null) => void;
  upsertIncomingSos: (s: IncomingSos) => void;
  dismissIncomingSos: (id: string) => void;
  clearIncomingSos: (id: string) => void;
  /**
   * B3.4 task D: an SOS cancel from `memberId`: closes that member's alert and remembers the cancel, also when the
   * cancel arrives before the SOS frame (unordered backlog replay) or after a restart or group switch.
   */
  cancelIncomingSos: (id: string, memberId: number, now: number) => void;
  isSosCancelled: (id: string, memberId: number) => boolean;
  /** B3.4 S1 review: the SOS a remembered cancel is for was heard (and suppressed): the cancel is kept longest. */
  noteCancelledSosHeard: (id: string, memberId: number) => void;
  setRadioError: (transport: string, message: string | null) => void;
  setRadioErrors: (errors: Record<string, string>) => void;
  startPing: (run: PingRun) => void;
  incrementForeignRelayed: () => void;
  setBridgeStats: (bridgeStats: BridgeStats | null) => void;
  /**
   * Stage 1 (= RoamMesh D3): the active group changes from `prevGroupId` (used when `outboxGroupId` is unknown) to
   * `nextGroupId`. Parks the current outbox under its group and restores the next group's. Delivery ticks are kept for
   * every group (message ids are unique). Live link state (members, alerts, ping) belongs to the radio channel and is
   * reset. Before, every switch cleared the outbox and the ticks of ALL groups.
   */
  switchOutboxGroup: (nextGroupId: string, prevGroupId: string | null, now: number) => void;
  /** Stage 1: a left or deleted group: drop its queued messages (its key is gone, they can never be sealed again). */
  forgetGroupOutbox: (groupId: string) => void;
  /**
   * A5 r6 final correction (owner decision 2026-12-08, item 1): protected queued operations whose originating signer or
   * authorization generation is not the active one (or that carry no tag). Kept here, encrypted at rest with this store,
   * inactive and visible to recovery: never transmitted, never activated, never removed by the app.
   */
  quarantinedOutbox: QuarantinedQueueItem[];
  /** Moves the named items of the active outbox into the quarantine (nothing is deleted; delivery ticks are kept). */
  quarantineOutbox: (msgIds: readonly string[], reason: QuarantineReason, now: number) => void;
  /** Keeps an item of another queue (friend messages) in the quarantine. */
  keepQuarantined: (entry: QuarantinedQueueItem) => void;
}

export type QuarantineReason = 'untagged' | 'identity_or_generation_mismatch';

export interface QuarantinedQueueItem {
  source: 'mesh' | 'friend';
  reason: QuarantineReason;
  atMs: number;
  groupId: string | null;
  /** The queued item exactly as it was (mesh OutboxItem or friend outbox item). */
  item: unknown;
}

const MAX_DELIVERIES = 200;

function syncDelivery(deliveries: Record<string, DeliveryRecord>, item: OutboxItem | undefined, expired = false): Record<string, DeliveryRecord> {
  if (!item) return deliveries;
  const next = {
    ...deliveries,
    [item.msgId]: { msgId: item.msgId, recipients: item.recipients, ackedBy: item.ackedBy, attempts: item.attempts, lastLinks: item.lastLinks, expired },
  };
  const keys = Object.keys(next);
  if (keys.length > MAX_DELIVERIES) for (const k of keys.slice(0, keys.length - MAX_DELIVERIES)) delete next[k];
  return next;
}

export const useMeshLinkStore = create<MeshLinkState>()(
  persist(
    (set, get) => ({
      members: {},
      membersByGroup: {},
      outbox: [],
      guardianRecords: [],
      outboxGroupId: null,
      outboxByGroup: {},
      deliveries: {},
      routesByMsg: {},
      mySos: null,
      incomingSos: {},
      cancelledSos: {},
      radioErrors: {},
      lastPing: null,
      foreignRelayedCount: 0,
      bridgeStats: null,
      quarantinedOutbox: [],
      quarantineOutbox: (msgIds, reason, now) =>
        set((s) => {
          const ids = new Set(msgIds);
          const moved = s.outbox.filter((i) => ids.has(i.msgId));
          if (moved.length === 0) return s;
          return {
            outbox: s.outbox.filter((i) => !ids.has(i.msgId)),
            quarantinedOutbox: [...(s.quarantinedOutbox ?? []), ...moved.map((item) => ({ source: 'mesh' as const, reason, atMs: now, groupId: s.outboxGroupId, item }))],
          };
        }),
      keepQuarantined: (entry) => set((s) => ({ quarantinedOutbox: [...(s.quarantinedOutbox ?? []), entry] })),
      noteRoutes: (msgId, routes) =>
        set((s) => {
          const prev = s.routesByMsg[msgId] ?? [];
          const merged = Array.from(new Set([...prev, ...routes]));
          if (merged.length === prev.length) return {};
          const next = { ...s.routesByMsg, [msgId]: merged };
          const keys = Object.keys(next);
          if (keys.length > MAX_DELIVERIES) for (const k of keys.slice(0, keys.length - MAX_DELIVERIES)) delete next[k];
          return { routesByMsg: next };
        }),
      heardMember: (info) => {
        const isNew = !get().members[info.memberId];
        set((s) => ({
          members: upsertMember(s.members, info),
          outbox: isNew ? addLateMember(s.outbox, info.memberId) : s.outbox,
        }));
        return isNew;
      },
      enqueueOutbox: (item) => set((s) => {
        const outbox = enqueue(s.outbox,item);
        const retained = new Set(outbox.map(entry => entry.msgId));
        let deliveries = syncDelivery(s.deliveries,item,!retained.has(item.msgId));
        for (const entry of s.outbox) {
          if (!retained.has(entry.msgId)) deliveries = syncDelivery(deliveries,entry,true);
        }
        return {outbox,deliveries};
      }),
      markOutboxSent: (msgId, now, links) =>
        set((s) => {
          const outbox = markSent(s.outbox, msgId, now, links);
          return { outbox, deliveries: syncDelivery(s.deliveries, outbox.find((i) => i.msgId === msgId)) };
        }),
      ack: (msgId, from, now) => {
        const s = get();
        // Stage 1 round 2: a message parked under another group cannot be acknowledged now (an ACK that reaches us was
        // sealed with the open group's key); before, a G2 member's ACK turned a parked G1 message 'Delivered'.
        if (!s.outbox.some((i) => i.msgId === msgId) && Object.values(s.outboxByGroup).some((q) => q.some((i) => i.msgId === msgId))) return false;
        let changed = false;
        let outbox = s.outbox;
        if (s.outbox.some((i) => i.msgId === msgId)) {
          const r = applyAck(s.outbox, msgId, from);
          outbox = r.items;
          changed = r.changed;
        }
        let deliveries = s.deliveries;
        const item = outbox.find((i) => i.msgId === msgId);
        if (item) deliveries = syncDelivery(deliveries, item);
        else if (deliveries[msgId] && !deliveries[msgId]!.ackedBy.includes(from)) {
          // Late ACK after the item left the queue: still update the ticks.
          const d = deliveries[msgId]!;
          deliveries = { ...deliveries, [msgId]: { ...d, ackedBy: d.ackedBy.concat(from), recipients: d.recipients.includes(from) ? d.recipients : d.recipients.concat(from) } };
          changed = true;
        }
        let lastPing = s.lastPing;
        if (lastPing && lastPing.id === msgId && lastPing.acks[from] === undefined) {
          lastPing = { ...lastPing, acks: { ...lastPing.acks, [from]: now - lastPing.sentMs } };
          changed = true;
        }
        set({ outbox, deliveries, lastPing });
        return changed;
      },
      pruneOutbox: (now) =>
        set((s) => {
          const kept = pruneOutbox(s.outbox, now);
          if (kept.length === s.outbox.length) return s;
          const keptIds = new Set(kept.map((i) => i.msgId));
          let deliveries = s.deliveries;
          for (const i of s.outbox) if (!keptIds.has(i.msgId)) deliveries = syncDelivery(deliveries, i, i.expiresMs > 0 && now >= i.expiresMs);
          return { outbox: kept, deliveries };
        }),
      removeOutbox: (msgId) => set((s) => ({ outbox: removeItem(s.outbox, msgId) })),
      setMySos: (mySos) => set({ mySos }),
      upsertIncomingSos: (alert) =>
        set((s) => {
          const prev = s.incomingSos[alert.id];
          if (sosCancelledIn(s.cancelledSos, alert.id, alert.memberId)) return s;
          if (prev && prev.seq > alert.seq) return s;
          return { incomingSos: { ...s.incomingSos, [alert.id]: { ...alert, dismissed: prev?.dismissed ?? alert.dismissed } } };
        }),
      dismissIncomingSos: (id) =>
        set((s) => (s.incomingSos[id] ? { incomingSos: { ...s.incomingSos, [id]: { ...s.incomingSos[id]!, dismissed: true } } } : s)),
      clearIncomingSos: (id) =>
        set((s) => {
          const next = { ...s.incomingSos };
          delete next[id];
          return { incomingSos: next };
        }),
      cancelIncomingSos: (id, memberId, now) =>
        set((s) => {
          const cancelledSos: Record<string, CancelledSos> = {};
          for (const [k, v] of Object.entries(migrateCancelledSos(s.cancelledSos))) if (now - v.atMs <= SOS_CANCEL_KEEP_MS) cancelledSos[k] = v;
          // B3.4 S1: remembered per sender and SOS id. A cancel from another member is kept under its own key and
          // never takes the slot of the SOS sender's cancel, nor suppresses that sender's SOS.
          const key = sosCancelKey(memberId, id);
          const known = cancelledSos[key];
          const alert = s.incomingSos[id];
          // B3.4 S1 review: a cancel of an SOS this phone showed (or saw before) is kept longest when the map is full.
          const heard = (known !== undefined && known.heard !== false) || alert?.memberId === memberId;
          cancelledSos[key] = { memberId, atMs: Math.max(known?.atMs ?? 0, now), heard };
          capCancelledSos(cancelledSos);
          if (!alert || alert.memberId !== memberId) return { cancelledSos };
          const incomingSos = { ...s.incomingSos };
          delete incomingSos[id];
          return { cancelledSos, incomingSos };
        }),
      isSosCancelled: (id, memberId) => sosCancelledIn(get().cancelledSos, id, memberId),
      noteCancelledSosHeard: (id, memberId) =>
        set((s) => {
          const key = sosCancelKey(memberId, id);
          const known = s.cancelledSos[key];
          if (!known || known.memberId !== memberId || known.heard !== false) return s;
          return { cancelledSos: { ...s.cancelledSos, [key]: { ...known, heard: true } } };
        }),
      setRadioError: (transport, message) =>
        set((s) => {
          const next = { ...s.radioErrors };
          if (message) next[transport] = message;
          else delete next[transport];
          return { radioErrors: next };
        }),
      setRadioErrors: (radioErrors) => set({ radioErrors }),
      startPing: (lastPing) => set({ lastPing }),
      incrementForeignRelayed: () => set((s) => ({ foreignRelayedCount: s.foreignRelayedCount + 1 })),
      setBridgeStats: (bridgeStats) => set({ bridgeStats }),
      switchOutboxGroup: (nextGroupId, prevGroupId) =>
        set((s) => {
          const current = s.outboxGroupId ?? prevGroupId ?? nextGroupId;
          if (current === nextGroupId) {
            // Stage 1 round 2: after leaveGroup the owner is null and the next group is already active, so this is
            // the path that must bring back that group's parked queue (merged, live copies win, no duplicates).
            const parked = s.outboxByGroup[nextGroupId];
            if (!parked) return s.outboxGroupId === nextGroupId ? s : { outboxGroupId: nextGroupId };
            const outboxByGroup = { ...s.outboxByGroup };
            delete outboxByGroup[nextGroupId];
            const live = new Set(s.outbox.map((i) => i.msgId));
            const outbox = [...parked.filter((i) => !live.has(i.msgId)), ...s.outbox].sort((x, y) => x.createdMs - y.createdMs);
            return { outbox, outboxGroupId: nextGroupId, outboxByGroup };
          }
          const outboxByGroup = { ...s.outboxByGroup };
          if (s.outbox.length > 0) outboxByGroup[current] = s.outbox;
          else delete outboxByGroup[current];
          const restored = outboxByGroup[nextGroupId] ?? [];
          delete outboxByGroup[nextGroupId];
          // B3.4 task D: this group's members are parked with it and the next group's come back (never wiped).
          const membersByGroup = { ...(s.membersByGroup ?? {}) };
          if (Object.keys(s.members).length > 0) membersByGroup[current] = s.members;
          else delete membersByGroup[current];
          const members = membersByGroup[nextGroupId] ?? {};
          delete membersByGroup[nextGroupId];
          return { members, membersByGroup, outbox: restored, outboxGroupId: nextGroupId, outboxByGroup, mySos: null, incomingSos: {}, lastPing: null };
        }),
      forgetGroupOutbox: (groupId) =>
        set((s) => {
          const outboxByGroup = { ...s.outboxByGroup };
          delete outboxByGroup[groupId];
          const membersByGroup = { ...(s.membersByGroup ?? {}) };
          delete membersByGroup[groupId];
          if (s.outboxGroupId !== groupId) return { outboxByGroup, membersByGroup };
          return { outboxByGroup, membersByGroup, members: {}, outbox: [], outboxGroupId: null, mySos: null, incomingSos: {}, lastPing: null };
        }),
    }),
    {
      name: MESH_LINK_STORAGE_KEY,
      storage: createJSONStorage(() => persistStateStorage),
      // B3.4 S1: version 1 keys remembered SOS cancels 'memberId:id' (version 0 keyed them by id alone). Everything
      // else saved is kept unchanged.
      version: 1,
      migrate: (persisted, fromVersion) => {
        if (!persisted || typeof persisted !== 'object') return persisted as never;
        const p = persisted as Record<string, unknown>;
        if (fromVersion >= 1) return p as never;
        return { ...p, cancelledSos: migrateCancelledSos(p.cancelledSos as Record<string, CancelledSos> | undefined) } as never;
      },
      // Outbox persists (store-and-forward survives an app restart). Incoming alerts and errors are live-only.
      // B3.4 task D: cancelled SOS ids persist, so a backlog replay after a restart cannot re-open a cancelled alert.
      partialize: (s) => ({ ...(s.guardianRecords.length ? { guardianRecords: s.guardianRecords } : {}), ...(s.quarantinedOutbox?.length ? { quarantinedOutbox: s.quarantinedOutbox } : {}), members: s.members, membersByGroup: s.membersByGroup, outbox: s.outbox, outboxGroupId: s.outboxGroupId, outboxByGroup: s.outboxByGroup, deliveries: s.deliveries, routesByMsg: s.routesByMsg, mySos: s.mySos, cancelledSos: s.cancelledSos }),
    },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useMeshLinkStore);
