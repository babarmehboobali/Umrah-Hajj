/**
 * MeshCloud Intelligence — provider-independent route selection.
 *
 * Every way of reaching a peer is a `Candidate` with measured numbers; `score()` weighs them for the kind of traffic
 * (a call wants low delay and continuity, a file wants verified completion, throughput and no cost, a small message
 * wants reliability and little overhead); `PathSelector` turns scores into decisions with hysteresis, so the route
 * does not flap. Nothing here knows about Cloudflare or Oracle: providers are names with a cost class.
 */

export type TrafficKind = 'call' | 'file' | 'message';
export type RouteKind = 'local' | 'direct' | 'relayed' | 'mailbox';

export interface Candidate {
  id: string;
  kind: RouteKind;
  /** '' for local and direct paths; the provider name for relayed and mailbox routes. */
  provider: string;
  available: boolean;
  /** End-to-end encrypted and authenticated (anything else scores zero). */
  secure: boolean;
  metered: boolean;
  rttMs: number | null;
  lossPct: number;
  goodputBps: number | null;
  /** Share of recent attempts that worked (0–1). */
  successRate: number;
  /** 1 = never dropped recently; falls with each flap. */
  stability: number;
  /** 1 = plenty or not applicable; 0 = exhausted. */
  quotaRemaining: number;
  /** 0 = free and unmetered (radio, direct), 1 = inside a free allowance, 2 = costs money or the user's metered data. */
  costClass: 0 | 1 | 2;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 0 = must not be used for this traffic; otherwise higher is better (roughly 0–1). */
export function score(c: Candidate, kind: TrafficKind): number {
  if (!c.available || !c.secure) return 0;
  if ((c.kind === 'relayed' || c.kind === 'mailbox') && c.quotaRemaining <= 0) return 0;
  const success = clamp01(c.successRate);
  const stability = clamp01(c.stability);
  const quota = c.kind === 'local' || c.kind === 'direct' ? 1 : clamp01(0.4 + c.quotaRemaining * 0.6);
  if (kind === 'call') {
    if (c.kind === 'mailbox') return 0; // a mailbox cannot carry a live call
    const latency = c.rttMs === null ? 0.5 : 1 / (1 + c.rttMs / 150);
    const loss = 1 - clamp01(c.lossPct / 10);
    const cost = c.costClass === 0 ? 1 : c.costClass === 1 ? 0.9 : 0.75;
    return (0.45 * latency + 0.25 * loss + 0.2 * stability + 0.1 * success) * cost * quota;
  }
  if (kind === 'file') {
    if (c.kind === 'mailbox') return 0.05 * success * quota; // only through the explicit, size-limited file store
    const throughput = c.goodputBps === null ? 0.4 : clamp01(Math.log10(Math.max(1, c.goodputBps / 50_000)) / 3);
    const cost = c.costClass === 0 ? 1 : c.costClass === 1 ? 0.45 : 0.12;
    const relayPenalty = c.kind === 'relayed' ? 0.3 : 1; // relays are reserved for calls and control traffic
    return (0.4 * success + 0.4 * throughput + 0.2 * stability) * cost * relayPenalty * quota;
  }
  // message: reliability first, then the least overhead
  const overhead = c.kind === 'local' ? 1 : c.kind === 'direct' ? 0.95 : c.kind === 'mailbox' ? 0.85 : 0.6;
  const cost = c.costClass === 0 ? 1 : c.costClass === 1 ? 0.9 : 0.7;
  return (0.6 * success + 0.2 * stability + 0.2 * overhead) * cost * quota;
}

export interface SelectorPolicy {
  /** A challenger must beat the current route by this fraction… */
  switchMargin: number;
  /** …continuously for this long… */
  dwellMs: number;
  /** …and not sooner than this after the last switch… */
  minHoldMs: number;
  /** …and not more often than this per minute. A dead current route is replaced at once, regardless. */
  maxSwitchesPerMinute: number;
}

export const DEFAULT_SELECTOR: Readonly<SelectorPolicy> = Object.freeze({ switchMargin: 0.15, dwellMs: 3_000, minHoldMs: 10_000, maxSwitchesPerMinute: 3 });

export interface Choice {
  id: string | null;
  switched: boolean;
  reason: 'none_usable' | 'first' | 'failover' | 'better' | 'kept' | 'held_hysteresis' | 'held_rate_limit';
}

export class PathSelector {
  private readonly policy: SelectorPolicy;
  private current = new Map<TrafficKind, string>();
  private challenger = new Map<TrafficKind, { id: string; since: number }>();
  private lastSwitch = new Map<TrafficKind, number>();
  private switchTimes = new Map<TrafficKind, number[]>();

  constructor(policy: Partial<SelectorPolicy> = {}) {
    this.policy = { ...DEFAULT_SELECTOR, ...policy };
  }

  currentRoute(kind: TrafficKind): string | null {
    return this.current.get(kind) ?? null;
  }

  private move(kind: TrafficKind, id: string, now: number): void {
    this.current.set(kind, id);
    this.challenger.delete(kind);
    this.lastSwitch.set(kind, now);
    const times = (this.switchTimes.get(kind) ?? []).filter((t) => now - t < 60_000);
    times.push(now);
    this.switchTimes.set(kind, times);
  }

  choose(kind: TrafficKind, candidates: readonly Candidate[], now: number): Choice {
    const scored = candidates.map((c) => ({ c, s: score(c, kind) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || (a.c.id < b.c.id ? -1 : 1));
    const best = scored[0];
    const curId = this.current.get(kind);
    if (!best) {
      this.current.delete(kind);
      this.challenger.delete(kind);
      return { id: null, switched: curId !== undefined, reason: 'none_usable' };
    }
    const cur = scored.find((x) => x.c.id === curId);
    if (curId === undefined) {
      this.move(kind, best.c.id, now);
      return { id: best.c.id, switched: true, reason: 'first' };
    }
    if (!cur) {
      this.move(kind, best.c.id, now); // the route in use is gone or unusable: continuity beats hysteresis
      return { id: best.c.id, switched: true, reason: 'failover' };
    }
    if (best.c.id === curId || best.s < cur.s * (1 + this.policy.switchMargin)) {
      this.challenger.delete(kind);
      return { id: curId, switched: false, reason: 'kept' };
    }
    const ch = this.challenger.get(kind);
    if (!ch || ch.id !== best.c.id) {
      this.challenger.set(kind, { id: best.c.id, since: now });
      return { id: curId, switched: false, reason: 'held_hysteresis' };
    }
    if (now - ch.since < this.policy.dwellMs || now - (this.lastSwitch.get(kind) ?? 0) < this.policy.minHoldMs) return { id: curId, switched: false, reason: 'held_hysteresis' };
    const recent = (this.switchTimes.get(kind) ?? []).filter((t) => now - t < 60_000).length;
    if (recent >= this.policy.maxSwitchesPerMinute) return { id: curId, switched: false, reason: 'held_rate_limit' };
    this.move(kind, best.c.id, now);
    return { id: best.c.id, switched: true, reason: 'better' };
  }
}

/** Running measurements per route (exponentially weighted), from which candidates are built. */
export class MetricsBook {
  private m = new Map<string, { rtt: number | null; loss: number; goodput: number | null; success: number; stability: number; lastFlapMs: number; samples: number }>();
  private readonly alpha: number;

  constructor(alpha = 0.3) {
    this.alpha = alpha;
  }

  private e(id: string): { rtt: number | null; loss: number; goodput: number | null; success: number; stability: number; lastFlapMs: number; samples: number } {
    let v = this.m.get(id);
    if (!v) {
      v = { rtt: null, loss: 0, goodput: null, success: 1, stability: 1, lastFlapMs: 0, samples: 0 };
      this.m.set(id, v);
    }
    return v;
  }
  private mix(old: number | null, x: number): number {
    return old === null ? x : old * (1 - this.alpha) + x * this.alpha;
  }
  noteRtt(id: string, ms: number): void {
    const v = this.e(id);
    v.rtt = this.mix(v.rtt, ms);
  }
  noteLoss(id: string, pct: number): void {
    const v = this.e(id);
    v.loss = this.mix(v.loss, pct);
  }
  noteGoodput(id: string, bps: number): void {
    const v = this.e(id);
    v.goodput = this.mix(v.goodput, bps);
  }
  noteResult(id: string, ok: boolean): void {
    const v = this.e(id);
    v.samples += 1;
    v.success = this.mix(v.success, ok ? 1 : 0);
  }
  /** The route dropped (socket closed, path lost). Stability recovers slowly while it stays up. */
  noteFlap(id: string, now: number): void {
    const v = this.e(id);
    v.stability = Math.max(0, v.stability - 0.34);
    v.lastFlapMs = now;
  }
  tick(now: number): void {
    for (const v of this.m.values()) if (v.stability < 1 && now - v.lastFlapMs > 60_000) v.stability = Math.min(1, v.stability + 0.05);
  }
  snapshot(id: string): { rttMs: number | null; lossPct: number; goodputBps: number | null; successRate: number; stability: number } {
    const v = this.e(id);
    return { rttMs: v.rtt === null ? null : Math.round(v.rtt), lossPct: v.loss, goodputBps: v.goodput, successRate: v.success, stability: v.stability };
  }
}
