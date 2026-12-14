/**
 * Bounded cooperative routing: binary Spray-and-Focus steered by PRoPHET delivery predictability.
 *
 *   - A packet starts with a signed copy budget L. A carrier hands half of its copies to a new carrier ("spray")
 *     until it holds one; the last copy moves only to a clearly better carrier ("focus"). No flooding: the number
 *     of carriers is bounded by L and the number of hops by the signed hop limit.
 *   - "Better" comes from encounters. Each device keeps, per destination address it cares about, the probability
 *     that it will meet that destination (Lindgren et al., PRoPHET: grows on contact, decays with time, transitive).
 *   - What a neighbour says about itself is a claim, not a fact (anyone can claim to reach anyone). Claims only
 *     decide where copies go; they never reduce the budget the origin keeps for itself, and the origin keeps its
 *     packet until a genuine receipt returns.
 */

export const PROPHET = {
  pInit: 0.75,
  beta: 0.25,
  gamma: 0.98,
  /** Aging unit. */
  unitMs: 60_000,
  /** A carrier is "better" only by this margin (stops copies bouncing between equals). */
  delta: 0.1,
  maxTags: 512,
  floor: 0.01,
} as const;

export interface TableSnapshot {
  v: 1;
  at: number;
  tags: Array<[string, number]>;
}

export class ContactTable {
  private p = new Map<string, number>();
  private lastAgedMs: number;

  constructor(nowMs: number) {
    this.lastAgedMs = nowMs;
  }

  age(nowMs: number): void {
    const units = Math.floor((nowMs - this.lastAgedMs) / PROPHET.unitMs);
    if (units <= 0) return;
    this.lastAgedMs += units * PROPHET.unitMs;
    const factor = Math.pow(PROPHET.gamma, units);
    for (const [tag, v] of this.p) {
      const next = v * factor;
      if (next < PROPHET.floor) this.p.delete(tag);
      else this.p.set(tag, next);
    }
  }

  get(tag: string): number {
    return this.p.get(tag) ?? 0;
  }

  private set(tag: string, v: number): void {
    this.p.delete(tag);
    this.p.set(tag, Math.min(1, v));
    while (this.p.size > PROPHET.maxTags) {
      const oldest = this.p.keys().next().value;
      if (oldest === undefined) break;
      this.p.delete(oldest);
    }
  }

  /** The neighbour itself listens on `tag` (direct encounter with the destination). */
  metOwner(tag: string): void {
    const old = this.get(tag);
    this.set(tag, old + (1 - old) * PROPHET.pInit);
  }

  /** The neighbour says it can reach `tag` through others (transitive, weighted down). */
  metCarrier(tag: string, trust = 1): void {
    const old = this.get(tag);
    this.set(tag, old + (1 - old) * PROPHET.pInit * PROPHET.beta * Math.max(0, Math.min(1, trust)));
  }

  /** Tags this device may advertise as reachable (above `min`), strongest first, at most `limit`. */
  reachable(min: number, limit: number): string[] {
    return Array.from(this.p.entries())
      .filter(([, v]) => v >= min)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([t]) => t);
  }

  get size(): number {
    return this.p.size;
  }

  snapshot(nowMs: number): TableSnapshot {
    this.age(nowMs);
    return { v: 1, at: nowMs, tags: Array.from(this.p.entries()) };
  }

  restore(raw: unknown, nowMs: number): number {
    const s = raw as Partial<TableSnapshot> | null;
    if (!s || s.v !== 1 || !Array.isArray(s.tags) || typeof s.at !== 'number') return 0;
    const units = Math.max(0, Math.floor((nowMs - s.at) / PROPHET.unitMs));
    const factor = Math.pow(PROPHET.gamma, units);
    let n = 0;
    for (const e of s.tags) {
      if (!Array.isArray(e) || typeof e[0] !== 'string' || typeof e[1] !== 'number' || !/^[0-9a-f]{32}$/.test(e[0])) continue;
      const v = Math.max(0, Math.min(1, e[1])) * factor;
      if (v >= PROPHET.floor) {
        this.set(e[0], v);
        n++;
      }
    }
    return n;
  }
}

export interface PeerView {
  /** The neighbour listens on the destination address itself. */
  ownsDestination: boolean;
  /** The neighbour claims it can reach the destination through others. */
  reachesDestination: boolean;
  /** The neighbour offers internet bridging and the packet allows it. */
  gatewayForPacket: boolean;
  /** The neighbour is willing to take custody of packets for others. */
  acceptsForeign: boolean;
  /** A paired device (its claims weigh more than a stranger's). */
  friend: boolean;
}

export interface ForwardInput {
  copies: number;
  hopsLeft: number;
  /** This device originated the packet. */
  own: boolean;
  selfP: number;
  peer: PeerView;
}

export interface ForwardDecision {
  /** Copies to hand over (0 = do not send). */
  give: number;
  /** Copies this device keeps afterwards (0 = drop own copy after the neighbour accepts). */
  keep: number;
  why: 'destination' | 'gateway' | 'spray' | 'focus' | 'no_hops' | 'not_willing' | 'not_better' | 'hold';
}

/**
 * How many copies to hand to this neighbour. Pure and deterministic: the same inputs always give the same answer.
 */
export function decideForward(i: ForwardInput): ForwardDecision {
  const hold = (why: ForwardDecision['why']): ForwardDecision => ({ give: 0, keep: i.copies, why });
  if (i.copies < 1) return hold('hold');

  // Final delivery needs no hop budget beyond the one hop being made and no willingness to relay.
  if (i.peer.ownsDestination) {
    // The destination needs one copy; the rest stay here until the receipt (the claim may be false).
    return { give: 1, keep: i.own ? i.copies : Math.max(0, i.copies - 1), why: 'destination' };
  }
  if (i.hopsLeft < 1) return hold('no_hops');
  if (!i.peer.acceptsForeign) return hold('not_willing');

  if (i.peer.gatewayForPacket) {
    // One copy to the gateway is enough: the hub de-duplicates. Keep the rest for the radio path.
    return { give: 1, keep: i.own ? i.copies : Math.max(1, i.copies - 1), why: 'gateway' };
  }

  const peerScore = i.peer.reachesDestination ? (i.peer.friend ? 0.6 : 0.4) : 0;
  if (i.copies > 1) {
    // Spray: half the copies to a new carrier. A stranger with no claim still gets copies (that is what makes the
    // first two users work without any history), but never more than half.
    const give = Math.floor(i.copies / 2);
    return { give, keep: i.copies - give, why: 'spray' };
  }
  // Focus: the single remaining copy moves only to a clearly better carrier. The origin never gives up its last copy.
  if (i.own) return hold('hold');
  if (peerScore > i.selfP + PROPHET.delta) return { give: 1, keep: 0, why: 'focus' };
  return hold('not_better');
}

/**
 * Initial copy budget for a new packet ("adaptive replication"): more for emergencies and tight deadlines, fewer in a
 * dense crowd where a few copies already reach many carriers.
 */
export function initialCopies(prio: number, lifetimeS: number, neighboursSeenRecently: number, max: number): number {
  const base = prio === 0 ? 12 : prio === 1 ? 4 : prio === 2 ? 6 : 3;
  let n = base;
  if (neighboursSeenRecently >= 12) n = Math.ceil(base / 2);
  else if (neighboursSeenRecently <= 2) n = Math.ceil(base * 1.5);
  if (lifetimeS <= 600 && prio <= 2) n += 2;
  return Math.max(1, Math.min(max, n));
}
