/**
 * v11.2 range & community relay — pure relay policy (no React Native imports, unit-tested in __tests__/relayPolicy.test.ts).
 *
 * - Priority: SOS / SOS-cancel are relayed first and are never probabilistically dropped or cancelled.
 * - Low-battery shedding: B3.4 DF-6 (owner decision 1): no relaying for anyone below 40 %, also while charging and
 *   for SOS (VOLUNTEER_RELAY_FLOOR_PCT). The older tiers below (< 30 % / < 15 %) can therefore never apply.
 * - Anti-abuse budget for foreign traffic: separate lower frame/byte/per-origin caps, relayed after own-group traffic.
 * - Crowd-density adaptation (100–1,000+ phones): probabilistic gossip relay + short jitter + cancel-on-heard-copy
 *   prevents broadcast storms while keeping 4–6 hop delivery high.
 * - Beacon relay & Max range duty cycle.
 */
import type { MeshChannel, WireFrame } from './MeshProtocol';

export type RelayPriority = 0 | 1 | 2 | 3;
export type RelayDutyCycleMode = 'eco_4s' | 'high_alert_1s' | 'max_range';

/** 0 = life-safety, 1 = delivery-critical, 2 = normal, 3 = cosmetic. */
export function channelPriority(ch: MeshChannel): RelayPriority {
  switch (ch) {
    case 'sos':
    case 'sos_cancel':
      return 0;
    case 'ack':
    case 'ping':
    case 'rollcall':
    case 'chat':
    case 'chat_ctrl':
    case 'anchor':
    case 'chime':
    case 'hajj_sync':
    case 'beacon_relay':
    case 'roster':
      return 1;
    case 'friend_carry':
    case 'hello':
    case 'voice':
    case 'photo':
    case 'read':
      return 2;
    case 'typing':
    case 'avatar':
    case 'avatar_req':
    default:
      return 3;
  }
}

/**
 * B3.4 policy fixes DF-6 (owner decision 1: "40% is a hard floor"): no relaying of anyone else's traffic below this,
 * whatever the tier, charging, an active SOS or the channel (emergency relay included). Relaying in this module is
 * always volunteer forwarding; the ledger asks the same minimum first, this keeps the legacy tiers from ever reading
 * as a lower rule. This phone's own messages and SOS never come here.
 */
export const VOLUNTEER_RELAY_FLOOR_PCT = 40;

/** False when a valid battery reading is below the volunteer floor (charging does not matter). */
export function aboveVolunteerFloor(batteryPct: number): boolean {
  return !(Number.isFinite(batteryPct) && batteryPct >= 0 && batteryPct < VOLUNTEER_RELAY_FLOOR_PCT);
}

/**
 * B3.4 LB (owner decision OWNER_DECISIONS_LOW_BATTERY_BRIDGE_2026-12-03, Option 1): this phone's OWN communication
 * below this level when not charging. Own SOS and SOS cancel still go out; SOS, SOS cancels and acknowledgements
 * addressed to this phone still arrive; other ordinary personal uploads pause (kept, sent after recovery); the user can
 * explicitly resume their own communication (`resumed`). Never affects volunteer forwarding (40 % floor).
 */
export const PERSONAL_LOW_BATTERY_PCT = 15;

export function personalLowBattery(batteryPct: number, charging: boolean, resumed: boolean): boolean {
  if (resumed || charging || !Number.isFinite(batteryPct) || batteryPct < 0) return false;
  return batteryPct < PERSONAL_LOW_BATTERY_PCT;
}

/** LB: the user's explicit resume is remembered until the battery recovers (15 % or charging) or they turn it off. */
export function lowBatteryResumeAfterReading(resumed: boolean, batteryPct: number, charging: boolean): boolean {
  if (!resumed) return false;
  if (charging) return false;
  if (Number.isFinite(batteryPct) && batteryPct >= PERSONAL_LOW_BATTERY_PCT) return false;
  return true;
}

/** Battery thresholds for relaying traffic (legacy tiers; DF-6: they only ever apply at or above the 40 % floor). */
export const RELAY_LOW_BATTERY_PCT = 30;
export const RELAY_CRITICAL_BATTERY_PCT = 15;
/** Below this, "Maximum range" steps down (unless SOS is active). */
export const MAX_RANGE_MIN_BATTERY_PCT = 15;

export type BatteryTier = 'normal' | 'low' | 'critical';

export function relayBatteryTier(batteryPct: number, charging = false): BatteryTier {
  if (charging || !Number.isFinite(batteryPct) || batteryPct < 0) return 'normal';
  if (batteryPct < RELAY_CRITICAL_BATTERY_PCT) return 'critical';
  if (batteryPct < RELAY_LOW_BATTERY_PCT) return 'low';
  return 'normal';
}

export interface RelayContext {
  batteryPct: number;
  charging?: boolean;
  /** An SOS from this phone or a group member is active — keep relaying everything delivery-critical. */
  sosActive?: boolean;
}

/**
 * Should this phone relay (re-broadcast) an OWN-GROUP member's frame on this channel?
 * - priority 0: always.
 * - critical battery: only priority 0 and acks (so SOS delivery can be confirmed); with an active SOS, priority <= 1.
 * - low battery: priority <= 1 (chat, acks, roll-call, beacons ...); voice, photos, typing, avatars are shed.
 * - normal: everything.
 */
export function shouldRelayChannel(ch: MeshChannel, ctx: RelayContext): boolean {
  // HD upgrades are direct-only: never re-broadcast, even on a full battery.
  if (ch === 'media_hd' || ch === 'hist_sync') return false;
  if (!aboveVolunteerFloor(ctx.batteryPct)) return false; // DF-6: also SOS, also while charging
  const pr = channelPriority(ch);
  if (pr === 0) return true;
  const tier = relayBatteryTier(ctx.batteryPct, ctx.charging);
  if (tier === 'critical') return ctx.sosActive ? pr <= 1 : ch === 'ack';
  if (tier === 'low') return pr <= 1;
  return true;
}

/**
 * Sliding-window relay budget for own-group traffic: a dense crowd cannot make one phone relay without limit.
 * Priority 0 (SOS) is never counted against or blocked by the budget.
 */
/** Review C04: own-group SOS keeps priority but is no longer unlimited (a compromised member cannot flood). */
export const OWN_SOS_RELAYS_PER_WINDOW = 24;

export class RelayBudget {
  private stamps: number[] = [];
  private sosStamps: number[] = [];
  constructor(
    private readonly maxPerWindow = 40,
    private readonly windowMs = 10_000,
    private readonly maxSosPerWindow = OWN_SOS_RELAYS_PER_WINDOW,
  ) {}
  allow(ch: MeshChannel, now: number): boolean {
    const from = now - this.windowMs;
    if (channelPriority(ch) === 0) {
      // Separate emergency bucket: SOS never competes with chat, but has its own hard ceiling.
      while (this.sosStamps.length > 0 && (this.sosStamps[0] ?? Infinity) <= from) this.sosStamps.shift();
      if (this.sosStamps.length >= this.maxSosPerWindow) return false;
      this.sosStamps.push(now);
      return true;
    }
    while (this.stamps.length > 0 && (this.stamps[0] ?? Infinity) <= from) this.stamps.shift();
    if (this.stamps.length >= this.maxPerWindow) return false;
    this.stamps.push(now);
    return true;
  }
  get used(): number {
    return this.stamps.length;
  }
  get usedSos(): number {
    return this.sosStamps.length;
  }
}

// ------------------------------------------------------------------ review C04: pending relay queue
/** Hard cap on scheduled (delayed) relays; SOS has reserved positions, nothing is unlimited. */
export const PENDING_RELAY_MAX = 300;
export const PENDING_RELAY_SOS_RESERVED = 60;

export type PendingAdmit = 'ok' | 'evict_non_sos' | 'reject';

/**
 * Admission for the pending relay queue: non-SOS may use at most MAX − RESERVED slots, SOS may use the reserved slots
 * and, when the queue is full, displace a non-SOS entry — but the total never exceeds PENDING_RELAY_MAX.
 */
export function admitPendingRelay(total: number, sosCount: number, isSos: boolean, max = PENDING_RELAY_MAX, reserved = PENDING_RELAY_SOS_RESERVED): PendingAdmit {
  const nonSos = Math.max(0, total - sosCount);
  if (!isSos) return nonSos >= max - reserved || total >= max ? 'reject' : 'ok';
  if (total < max) return 'ok';
  return nonSos > 0 ? 'evict_non_sos' : 'reject';
}

// ------------------------------------------------------------------ range: adaptive multi-hop (peer scoring)
/**
 * Peer quality table for adaptive routing (instead of raising TTL). Per immediate neighbour it tracks:
 *  - signal strength (EWMA of RSSI from beacons),
 *  - freshness (last heard),
 *  - delivery usefulness: how often that neighbour handed us NEW authenticated frames vs. duplicates, and how often a
 *    frame we carried to it was later acknowledged.
 * Bounded LRU (1,000 peers), pure and unit-tested.
 */
export interface PeerScoreEntry {
  rssi: number | null;
  lastSeenMs: number;
  novel: number;
  dup: number;
  handed: number;
  acked: number;
}

export const PEER_SCORE_MAX_PEERS = 1000;
export const PEER_FRESH_MS = 60_000;

export class PeerScoreTable {
  private peers = new Map<string, PeerScoreEntry>();
  constructor(private readonly maxPeers = PEER_SCORE_MAX_PEERS) {}

  private touch(id: string, now: number): PeerScoreEntry {
    let e = this.peers.get(id);
    if (e) this.peers.delete(id);
    else e = { rssi: null, lastSeenMs: now, novel: 0, dup: 0, handed: 0, acked: 0 };
    e.lastSeenMs = Math.max(e.lastSeenMs, now);
    this.peers.set(id, e);
    while (this.peers.size > this.maxPeers) {
      const oldest = this.peers.keys().next().value;
      if (oldest === undefined) break;
      this.peers.delete(oldest);
    }
    return e;
  }

  noteRssi(id: string, rssi: number, now: number): void {
    if (!id || !Number.isFinite(rssi) || rssi >= 0 || rssi <= -127) return;
    const e = this.touch(id, now);
    e.rssi = e.rssi === null ? rssi : Math.round((e.rssi * 0.7 + rssi * 0.3) * 10) / 10;
  }
  noteFrame(id: string, novel: boolean, now: number): void {
    if (!id) return;
    const e = this.touch(id, now);
    if (novel) e.novel = Math.min(10_000, e.novel + 1);
    else e.dup = Math.min(10_000, e.dup + 1);
  }
  noteHanded(id: string, now: number): void {
    if (!id) return;
    const e = this.touch(id, now);
    e.handed = Math.min(10_000, e.handed + 1);
  }
  noteAcked(id: string, now: number): void {
    if (!id) return;
    const e = this.touch(id, now);
    e.acked = Math.min(e.handed, e.acked + 1);
  }
  get(id: string): PeerScoreEntry | undefined {
    return this.peers.get(id);
  }
  get size(): number {
    return this.peers.size;
  }

  /** 0..1. Unknown peers score 0.5 (neutral) so new phones are never starved. */
  score(id: string, now: number): number {
    const e = this.peers.get(id);
    if (!e) return 0.5;
    const age = Math.max(0, now - e.lastSeenMs);
    const fresh = age >= PEER_FRESH_MS * 5 ? 0 : 1 - age / (PEER_FRESH_MS * 5);
    const sig = e.rssi === null ? 0.5 : Math.min(1, Math.max(0, (e.rssi + 100) / 50));
    const seen = e.novel + e.dup;
    const novelty = seen === 0 ? 0.5 : (e.novel + 1) / (seen + 2);
    const delivery = e.handed === 0 ? 0.5 : (e.acked + 1) / (e.handed + 2);
    return Math.round((0.25 * sig + 0.25 * fresh + 0.25 * novelty + 0.25 * delivery) * 1000) / 1000;
  }

  /** Peers ordered best first (used to spend scarce spray-and-wait copies on the most useful carriers). */
  ranked(ids: readonly string[], now: number): string[] {
    return [...ids].sort((a, b) => this.score(b, now) - this.score(a, now));
  }
}

/**
 * Distance-aware relay adaptation (dense crowds only, never SOS): a copy heard from a very close neighbour (strong RSSI)
 * adds little new coverage, so we relay it less often and later; a copy from a far neighbour (weak RSSI) is at the edge
 * of its coverage, so we relay sooner and more often. TTL is never raised.
 */
export function adaptRelayPlan(plan: CrowdRelayPlan, ingressRssi: number | null | undefined, isSos: boolean): CrowdRelayPlan {
  if (isSos || plan.probability >= 1 || typeof ingressRssi !== 'number' || !Number.isFinite(ingressRssi)) return plan;
  if (ingressRssi >= -55) {
    return { ...plan, probability: Math.max(0.1, plan.probability * 0.6), minDelayMs: Math.round(plan.minDelayMs * 1.5), maxDelayMs: Math.round(plan.maxDelayMs * 1.5) };
  }
  if (ingressRssi <= -80) {
    return { ...plan, probability: Math.min(1, plan.probability * 1.3), minDelayMs: Math.round(plan.minDelayMs * 0.5), maxDelayMs: Math.round(plan.maxDelayMs * 0.5) };
  }
  return plan;
}

/** Orders pending relays: lower priority number first, then oldest first (stable). */
export function sortByRelayPriority<T extends { ch: MeshChannel; queuedMs: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => channelPriority(a.ch) - channelPriority(b.ch) || a.queuedMs - b.queuedMs);
}

// ------------------------------------------------------------------ community (foreign-group) relay
export const MAX_FOREIGN_CIPHERTEXT_CHARS = 16_384;
export const FOREIGN_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
const HEX_RE = /^[0-9a-f]+$/i;

export interface ForeignRelayContext {
  communityRelayEnabled: boolean;
  batteryPct: number;
  charging?: boolean;
}

/**
 * Battery & switch gate for relaying OTHER groups' opaque encrypted frames:
 * - Switch OFF -> false.
 * - Below 15% (not charging) -> OFF (preserves phone battery for user's own SOS).
 * - Below 30% (not charging) -> SOS / SOS-cancel only.
 * - 30%+ (or charging) -> priority <= 2 except photos (typing/avatars/photos stay group-local).
 */
export function shouldRelayForeignChannel(ch: MeshChannel, ctx: ForeignRelayContext): boolean {
  if (ch === 'media_hd' || ch === 'hist_sync') return false;
  if (!ctx.communityRelayEnabled) return false;
  if (!aboveVolunteerFloor(ctx.batteryPct)) return false; // DF-6: also SOS, also while charging
  const tier = relayBatteryTier(ctx.batteryPct, ctx.charging);
  if (tier === 'critical') return false;
  if (tier === 'low') return ch === 'sos' || ch === 'sos_cancel';
  return channelPriority(ch) <= 2 && ch !== 'photo' && ch !== 'roster';
}

/**
 * Structural validation of a foreign WireFrame envelope WITHOUT needing the sender's group key.
 * Rejects malformed, oversized, or stale/future-skewed envelopes without decrypting or leaking anything.
 */
export function isValidForeignEnvelopeShape(
  frame: Pick<WireFrame, 'o' | 'ch' | 'env'>,
  nowMs: number,
  maxCiphertextChars = MAX_FOREIGN_CIPHERTEXT_CHARS,
  maxClockSkewMs = FOREIGN_CLOCK_SKEW_MS,
): boolean {
  const e = frame.env as Record<string, unknown> | null;
  if (!e || typeof e !== 'object') return false;
  if (typeof e.nonceHex !== 'string' || e.nonceHex.length < 16 || e.nonceHex.length > 64 || !HEX_RE.test(e.nonceHex)) return false;
  if (typeof e.senderId !== 'number' || !Number.isInteger(e.senderId) || e.senderId !== frame.o) return false;
  if (typeof e.timestampMs !== 'number' || !Number.isFinite(e.timestampMs)) return false;
  if (Math.abs(nowMs - e.timestampMs) > maxClockSkewMs) return false;
  if (typeof e.ciphertextBase64 !== 'string' || e.ciphertextBase64.length === 0 || e.ciphertextBase64.length > maxCiphertextChars) return false;
  if (typeof e.signatureHex !== 'string' || e.signatureHex.length < 32 || e.signatureHex.length > 128 || !HEX_RE.test(e.signatureHex)) return false;
  return true;
}

export function estimateWireFrameBytes(frame: Pick<WireFrame, 'env'>): number {
  const e = frame.env as { ciphertextBase64?: unknown } | null;
  const ctLen = typeof e?.ciphertextBase64 === 'string' ? e.ciphertextBase64.length : 0;
  return ctLen + 256;
}

/**
 * Anti-abuse budget for foreign traffic (separate from own-group RelayBudget):
 * - Enforces lower global frame rate + byte budget + per-origin rate limit over a sliding window.
 * - Origin table is bounded (LRU) so 1,000+ phones cannot cause unbounded memory growth.
 * - Foreign SOS bypasses the shared non-SOS frame/byte caps (bounded only by a generous per-origin anti-loop guard).
 */
/** Global cap on foreign frames labelled SOS (rotating origin ids cannot dodge this). */
export const FOREIGN_SOS_GLOBAL_PER_WINDOW = 20;
/** Per immediate radio neighbour — the link cannot be spoofed by rotating `frame.o`. */
export const FOREIGN_SOS_PER_NEIGHBOUR_PER_WINDOW = 8;
/** Fairness cap: one sealed group (routing tag) cannot consume the whole non-SOS window. */
export const FOREIGN_PER_GROUP_PER_WINDOW = 6;

export class ForeignRelayBudget {
  private events: Array<{ ts: number; bytes: number }> = [];
  private totalBytes = 0;
  private origins = new Map<number, number[]>();
  private sosOrigins = new Map<number, number[]>();
  private sosEvents: number[] = [];
  private sosNeighbours = new Map<string, number[]>();
  private groups = new Map<string, number[]>();

  constructor(
    private readonly maxFramesPerWindow = 12,
    private readonly maxBytesPerWindow = 24_576,
    private readonly maxPerOriginPerWindow = 4,
    private readonly windowMs = 10_000,
    private readonly maxTrackedOrigins = 1000,
    private readonly maxSosPerOriginPerWindow = 8,
    private readonly maxSosGlobalPerWindow = FOREIGN_SOS_GLOBAL_PER_WINDOW,
    private readonly maxSosPerNeighbourPerWindow = FOREIGN_SOS_PER_NEIGHBOUR_PER_WINDOW,
    private readonly maxPerGroupPerWindow = FOREIGN_PER_GROUP_PER_WINDOW,
  ) {}

  private pruneWindow(now: number) {
    const cutoff = now - this.windowMs;
    while (this.events.length > 0 && (this.events[0]?.ts ?? Infinity) <= cutoff) {
      const removed = this.events.shift();
      if (removed) this.totalBytes = Math.max(0, this.totalBytes - removed.bytes);
    }
  }

  private pruneOriginMap(map: Map<number, number[]>, originId: number, cutoff: number): number[] {
    let arr = map.get(originId);
    if (arr) {
      while (arr.length > 0 && (arr[0] ?? Infinity) <= cutoff) arr.shift();
      map.delete(originId);
      if (arr.length > 0) map.set(originId, arr);
      else arr = undefined;
    }
    while (map.size >= this.maxTrackedOrigins) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    return arr ?? [];
  }

  private pruneStringMap(map: Map<string, number[]>, key: string, cutoff: number): number[] {
    let arr = map.get(key);
    if (arr) {
      while (arr.length > 0 && (arr[0] ?? Infinity) <= cutoff) arr.shift();
      map.delete(key);
      if (arr.length > 0) map.set(key, arr);
      else arr = undefined;
    }
    while (map.size >= this.maxTrackedOrigins) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    return arr ?? [];
  }

  allow(
    ch: MeshChannel,
    originId: number,
    bytes: number,
    now: number,
    opts?: { neighbourId?: string | null; groupHash?: string | null; dryRun?: boolean },
  ): boolean {
    const dry = Boolean(opts?.dryRun);
    const cutoff = now - this.windowMs;
    if (channelPriority(ch) === 0) {
      const sosEvents = this.sosEvents.filter((t) => t > cutoff);
      if (sosEvents.length >= this.maxSosGlobalPerWindow) return false;
      const neighbour = (opts?.neighbourId && opts.neighbourId.length > 0) ? opts.neighbourId : '?';
      const neigh = this.pruneStringMap(this.sosNeighbours, neighbour, cutoff);
      if (neigh.length >= this.maxSosPerNeighbourPerWindow) return false;
      const arr = this.pruneOriginMap(this.sosOrigins, originId, cutoff);
      if (arr.length >= this.maxSosPerOriginPerWindow) return false;
      if (dry) return true;
      arr.push(now);
      this.sosOrigins.set(originId, arr);
      neigh.push(now);
      this.sosNeighbours.set(neighbour, neigh);
      this.sosEvents = sosEvents;
      this.sosEvents.push(now);
      return true;
    }

    this.pruneWindow(now);
    const safeBytes = Math.max(0, bytes);
    if (this.events.length >= this.maxFramesPerWindow) return false;
    if (this.totalBytes + safeBytes > this.maxBytesPerWindow) return false;

    const arr = this.pruneOriginMap(this.origins, originId, cutoff);
    if (arr.length >= this.maxPerOriginPerWindow) return false;

    const group = (opts?.groupHash && opts.groupHash.length > 0) ? opts.groupHash : null;
    let gArr: number[] | null = null;
    if (group) {
      gArr = this.pruneStringMap(this.groups, group, cutoff);
      if (gArr.length >= this.maxPerGroupPerWindow) return false;
    }

    if (dry) return true;
    arr.push(now);
    this.origins.set(originId, arr);
    if (group && gArr) {
      gArr.push(now);
      this.groups.set(group, gArr);
    }
    this.events.push({ ts: now, bytes: safeBytes });
    this.totalBytes += safeBytes;
    return true;
  }

  /** Peek whether a frame would be admitted right now, without consuming the budget. */
  wouldAllow(
    ch: MeshChannel,
    originId: number,
    bytes: number,
    now: number,
    opts?: { neighbourId?: string | null; groupHash?: string | null },
  ): boolean {
    return this.allow(ch, originId, bytes, now, { ...opts, dryRun: true });
  }

  get trackedOriginsCount(): number {
    return this.origins.size;
  }
  get usedFrames(): number {
    return this.events.length;
  }
  get usedBytes(): number {
    return this.totalBytes;
  }
  get usedSosFrames(): number {
    return this.sosEvents.length;
  }
}

// ------------------------------------------------------------------ crowd-density adaptation
export const CROWD_SPARSE_THRESHOLD = 6;
export const CROWD_TRACKER_MAX_PEERS = 1000;
export const CROWD_TRACKER_TTL_MS = 60_000;
/** count() re-prunes expired peers at most this often. */
export const CROWD_TRACKER_PRUNE_EVERY_MS = 1_000;

/** Bounded LRU neighbour tracker across all groups (estimates local crowd density). */
export class CrowdPeerTracker {
  private peers = new Map<string, number>();
  private lastPruneMs = Number.NEGATIVE_INFINITY;
  constructor(
    private readonly maxPeers = CROWD_TRACKER_MAX_PEERS,
    private readonly ttlMs = CROWD_TRACKER_TTL_MS,
  ) {}

  note(peerKey: string, now: number): void {
    this.peers.delete(peerKey);
    this.peers.set(peerKey, now);
    while (this.peers.size > this.maxPeers) {
      const oldest = this.peers.keys().next().value;
      if (oldest === undefined) break;
      this.peers.delete(oldest);
    }
  }

  prune(now: number): void {
    const cutoff = now - this.ttlMs;
    for (const [k, ts] of this.peers.entries()) {
      if (ts <= cutoff) this.peers.delete(k);
    }
  }

  /**
   * v11.3.0: the full prune is O(peers) and count() runs on every relay decision — in a dense crowd
   * that is ~1,000 map visits per frame. Prune at most once per second (a ≤1 s stale count is fine for a
   * density estimate); the size cap in note() still holds at all times.
   */
  count(now: number): number {
    if (now - this.lastPruneMs >= CROWD_TRACKER_PRUNE_EVERY_MS || now < this.lastPruneMs) {
      this.prune(now);
      this.lastPruneMs = now;
    }
    return this.peers.size;
  }

  clear(): void {
    this.peers.clear();
    this.lastPruneMs = Number.NEGATIVE_INFINITY;
  }
}

export interface CrowdRelayInput {
  ch: MeshChannel;
  isForeign: boolean;
  neighbourCount: number;
  /** Optional active connected link count (BLE GATT + Nearby + UDP). Keeps gossip reliable on bounded-degree links. */
  connectedLinks?: number;
}

export interface CrowdRelayPlan {
  probability: number;
  minDelayMs: number;
  maxDelayMs: number;
  /** Cancel pending relay if >= this many other relay copies (ttl < sourceTtl) arrive before timer fires. */
  cancelAfterRelayCopies: number;
}

/**
 * Probabilistic + jitter + copy-suppression plan for dense crowds (100–1,000+ phones).
 * - SOS always relays immediately (probability 1, never cancelled).
 * - Sparse (<= 6 neighbours): relays reliably; foreign yields 25-75 ms behind own-group.
 * - Dense (> 6 neighbours): relay probability falls with neighbour count, plus random jitter and
 *   cancellation if another neighbour already relayed copies forward.
 */
export function computeCrowdRelayPlan(input: CrowdRelayInput): CrowdRelayPlan {
  if (channelPriority(input.ch) === 0) {
    return { probability: 1, minDelayMs: 0, maxDelayMs: 0, cancelAfterRelayCopies: Infinity };
  }
  const n = Math.max(0, input.neighbourCount);
  if (n <= CROWD_SPARSE_THRESHOLD) {
    return {
      probability: 1,
      minDelayMs: input.isForeign ? 25 : 0,
      maxDelayMs: input.isForeign ? 75 : 0,
      cancelAfterRelayCopies: Infinity,
    };
  }
  const boundedLinks = typeof input.connectedLinks === 'number' && input.connectedLinks > 0;
  const effectiveN = boundedLinks ? Math.min(n, Math.max(input.connectedLinks!, 8)) : n;
  const targetRelays = input.isForeign ? 8 : 10;
  const minProb = input.isForeign ? 0.14 : 0.25;
  const probability = Math.min(1, Math.max(minProb, targetRelays / effectiveN));
  const minDelayMs = input.isForeign ? 60 : 15;
  const maxDelayMs = input.isForeign ? Math.min(360, 120 + n * 2) : Math.min(160, 50 + n);
  // v11.3.0 (crowd stress sim): own-group frames on bounded links wait for 4 overheard copies before
  // cancelling — +5–10 % coverage at the TTL edge in a 1,000-phone plaza for ~20 % more own-group airtime.
  const boundedCancel = input.isForeign ? 3 : 4;
  const cancelAfterRelayCopies = boundedLinks && input.connectedLinks! <= 10 ? boundedCancel : n >= 30 ? 2 : 3;
  return { probability, minDelayMs, maxDelayMs, cancelAfterRelayCopies };
}

// ------------------------------------------------------------------ beacon relay
/** A member's beacon is re-broadcast at most once per this window (SOS beacons faster). */
export const BEACON_RELAY_EVERY_MS = 10_000;
export const BEACON_RELAY_SOS_EVERY_MS = 3_000;
/** A relayed beacon is ignored for the radar if we heard that member directly this recently. */
export const DIRECT_BEACON_FRESH_MS = 15_000;

export interface BeaconRelayInput {
  senderId: number;
  selfId: number;
  isSos: boolean;
  nowMs: number;
  lastRelayedMs: number | undefined;
  ctx: RelayContext;
}

/** Should we re-broadcast a beacon we just heard directly over BLE? */
export function shouldRelayBeacon(i: BeaconRelayInput): boolean {
  if (i.senderId === i.selfId || i.senderId <= 0) return false;
  if (!aboveVolunteerFloor(i.ctx.batteryPct)) return false; // DF-6: an SOS beacon too, also while charging
  if (!i.isSos && !shouldRelayChannel('beacon_relay', i.ctx)) return false;
  const every = i.isSos ? BEACON_RELAY_SOS_EVERY_MS : BEACON_RELAY_EVERY_MS;
  return i.lastRelayedMs === undefined || i.nowMs - i.lastRelayedMs >= every;
}

/** Use a relayed beacon for the radar only if the member is not heard directly (direct RSSI is better). */
export function acceptRelayedBeacon(senderId: number, selfId: number, lastDirectMs: number | undefined, nowMs: number): boolean {
  if (senderId === selfId || senderId <= 0) return false;
  return lastDirectMs === undefined || nowMs - lastDirectMs > DIRECT_BEACON_FRESH_MS;
}

/** Body carried on the 'beacon_relay' channel. */
export interface BeaconRelayBody {
  /** The original 16-byte BLE beacon, base64 (still MAC-checked with the group key by the receiver). */
  b: string;
  /** RSSI the relaying phone measured (dBm) — informational only, never used for distance. */
  r: number;
}

export function isBeaconRelayBody(x: unknown): x is BeaconRelayBody {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  return typeof o.b === 'string' && o.b.length > 0 && o.b.length <= 64 && typeof o.r === 'number' && Number.isFinite(o.r);
}

// ------------------------------------------------------------------ duty cycle
export interface DutyCycleInput {
  /** What the adaptive logic picked (eco when everyone is close and still, else 1 s). */
  adaptive: 'eco_4s' | 'high_alert_1s';
  maxRangeEnabled: boolean;
  batteryPct: number;
  charging?: boolean;
  sosActive: boolean;
  /** v11.3.0 battery saver (default on): slower beacons under 20 % battery or while the phone is still. */
  batterySaver?: boolean;
  /** phone has not moved for a while (accelerometer) */
  stationary?: boolean;
  /** someone in the group is separated / lost signal / stillness alert — never slow down then */
  groupAlarm?: boolean;
}

export const BATTERY_SAVER_PCT = 20;

/** v11.3.0: should the battery saver force the slow (4 s) beacon? */
export function batterySaverActive(i: DutyCycleInput): boolean {
  if (!i.batterySaver || i.sosActive || i.charging || i.groupAlarm) return false;
  const low = Number.isFinite(i.batteryPct) && i.batteryPct >= 0 && i.batteryPct < BATTERY_SAVER_PCT;
  return low || i.stationary === true;
}

/** The user's Maximum-range choice wins, except below 15 % battery (unless SOS / charging). */
export function resolveDutyCycleMode(i: DutyCycleInput): RelayDutyCycleMode {
  if (batterySaverActive(i)) return 'eco_4s';
  if (!i.maxRangeEnabled) return i.adaptive;
  if (i.sosActive || i.charging || !Number.isFinite(i.batteryPct) || i.batteryPct < 0 || i.batteryPct >= MAX_RANGE_MIN_BATTERY_PCT) return 'max_range';
  return 'high_alert_1s';
}
