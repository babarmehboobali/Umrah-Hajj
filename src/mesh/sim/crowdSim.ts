/**
 * v11.3.0 crowd stress simulator (test-only; never imported by the app).
 * Runs the REAL relay pipeline — decideIncoming + SeenCache dedup, computeCrowdRelayPlan
 * (probability, jitter, copy suppression), RelayBudget and CrowdPeerTracker — over a synthetic
 * crowd of N phones with bounded links, so floods, TTL, dedup and memory caps can be measured.
 */
import { decideIncoming, makeFrame, SeenCache, type MeshChannel, type WireFrame } from '../MeshProtocol';
import { computeCrowdRelayPlan, CrowdPeerTracker, RelayBudget } from '../RelayPolicy';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CrowdSimOptions {
  peers: number;
  /** Side of the square area in metres. */
  areaM: number;
  /** Radio range in metres. */
  rangeM: number;
  /** Max simultaneous links per phone (BLE GATT ~6–8, plus Nearby/LAN). */
  maxLinks: number;
  seed?: number;
  /** Per-hop air + processing latency. */
  hopMs?: number;
  /** Fraction of phones that are in the sender's own group (the rest relay as "foreign"). */
  ownGroupShare?: number;
  seenCacheSize?: number;
}

export interface Node {
  id: number;
  x: number;
  y: number;
  links: number[];
  /** Phones heard in radio range (crowd-density estimate input). */
  heard: number;
  seen: SeenCache;
  budget: RelayBudget;
  tracker: CrowdPeerTracker;
  ownGroup: boolean;
}

export interface FloodStats {
  reached: number;
  reachableWithinTtl: number;
  transmissions: number;
  duplicatesHeard: number;
  cancelled: number;
  budgetBlocked: number;
  events: number;
  maxSeenSize: number;
  maxHops: number;
  lastDeliveryMs: number;
  doubleSends: number;
}

export function buildCrowd(o: CrowdSimOptions): Node[] {
  const rnd = mulberry32(o.seed ?? 1);
  const own = o.ownGroupShare ?? 1;
  const nodes: Node[] = [];
  for (let i = 0; i < o.peers; i++) {
    nodes.push({
      id: i + 1,
      x: rnd() * o.areaM,
      y: rnd() * o.areaM,
      links: [],
      heard: 0,
      seen: new SeenCache(o.seenCacheSize ?? 8000, 30 * 60_000),
      budget: new RelayBudget(),
      tracker: new CrowdPeerTracker(),
      ownGroup: i === 0 || rnd() < own,
    });
  }
  // grid buckets so building 1000+ nodes stays O(n)
  const cell = o.rangeM;
  const grid = new Map<string, Node[]>();
  for (const n of nodes) {
    const k = `${Math.floor(n.x / cell)}:${Math.floor(n.y / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(n);
  }
  const r2 = o.rangeM * o.rangeM;
  const linkSets = nodes.map(() => new Set<number>());
  for (const n of nodes) {
    const cx = Math.floor(n.x / cell);
    const cy = Math.floor(n.y / cell);
    const cand: Array<{ id: number; d: number }> = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const m of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (m.id === n.id) continue;
          const d = (m.x - n.x) ** 2 + (m.y - n.y) ** 2;
          if (d <= r2) cand.push({ id: m.id, d });
        }
    n.heard = cand.length;
    cand.sort((a, b) => a.d - b.d);
    for (const c of cand) {
      if (linkSets[n.id - 1]!.size >= o.maxLinks) break;
      if (linkSets[c.id - 1]!.size >= o.maxLinks) continue;
      linkSets[n.id - 1]!.add(c.id);
      linkSets[c.id - 1]!.add(n.id);
    }
  }
  nodes.forEach((n, i) => (n.links = [...linkSets[i]!]));
  return nodes;
}

/** Hop distances from `src` over links (BFS). */
export function hopDistances(nodes: Node[], src: number): Int32Array {
  const dist = new Int32Array(nodes.length + 1).fill(-1);
  dist[src] = 0;
  const q = [src];
  for (let h = 0; h < q.length; h++) {
    const u = q[h]!;
    for (const v of nodes[u - 1]!.links)
      if (dist[v] === -1) {
        dist[v] = dist[u]! + 1;
        q.push(v);
      }
  }
  return dist;
}

interface Ev {
  t: number;
  kind: 'rx' | 'tx';
  node: number;
  frame: WireFrame;
  seq: number;
}

/** Min-heap on (t, seq) — keeps 1000-peer floods O(E log E). */
class Heap {
  private a: Ev[] = [];
  get size(): number {
    return this.a.length;
  }
  private less(i: number, j: number): boolean {
    const x = this.a[i]!;
    const y = this.a[j]!;
    return x.t < y.t || (x.t === y.t && x.seq < y.seq);
  }
  push(e: Ev): void {
    const a = this.a;
    a.push(e);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      [a[i], a[p]] = [a[p]!, a[i]!];
      i = p;
    }
  }
  pop(): Ev | undefined {
    const a = this.a;
    if (a.length === 0) return undefined;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(l, m)) m = l;
        if (r < a.length && this.less(r, m)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m]!, a[i]!];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Floods one or more frames from the given senders and runs the relay pipeline until quiet.
 * Returns stats for the FIRST frame (others add background load).
 */
export function runFlood(
  nodes: Node[],
  sends: Array<{ from: number; ch: MeshChannel; id: string; atMs?: number }>,
  opts: { seed?: number; hopMs?: number; maxEvents?: number } = {},
): FloodStats {
  const rnd = mulberry32(opts.seed ?? 7);
  const hopMs = opts.hopMs ?? 30;
  const maxEvents = opts.maxEvents ?? 2_000_000;
  const heap = new Heap();
  let seq = 0;
  const target = sends[0]!;
  const pending = new Map<string, { copies: number; cancelAt: number; cancelled: boolean }>();
  const sentBy = new Set<string>();
  const stats: FloodStats = {
    reached: 0,
    reachableWithinTtl: 0,
    transmissions: 0,
    duplicatesHeard: 0,
    cancelled: 0,
    budgetBlocked: 0,
    events: 0,
    maxSeenSize: 0,
    maxHops: 0,
    lastDeliveryMs: 0,
    doubleSends: 0,
  };
  const t0Ms = 1_000_000;
  for (const s of sends) {
    const f = makeFrame(s.id, s.from, s.ch, {});
    heap.push({ t: t0Ms + (s.atMs ?? 0), kind: 'tx', node: s.from, frame: f, seq: seq++ });
    nodes[s.from - 1]!.seen.add(s.id, t0Ms);
  }
  const startTtl = makeFrame(target.id, target.from, target.ch, {}).ttl;
  const reachedSet = new Set<number>([target.from]);
  for (let ev = heap.pop(); ev; ev = heap.pop()) {
    if (++stats.events > maxEvents) throw new Error('crowdSim: event cap hit (runaway flood?)');
    const n = nodes[ev.node - 1]!;
    if (ev.kind === 'tx') {
      const key = `${ev.node}|${ev.frame.id}`;
      const p = pending.get(key);
      if (p?.cancelled) continue;
      if (sentBy.has(key)) {
        stats.doubleSends++;
        continue;
      }
      sentBy.add(key);
      if (ev.frame.id === target.id) stats.transmissions++;
      for (const v of n.links) heap.push({ t: ev.t + hopMs, kind: 'rx', node: v, frame: ev.frame, seq: seq++ });
      continue;
    }
    // rx
    n.tracker.note(String(ev.frame.o), ev.t);
    const key = `${ev.node}|${ev.frame.id}`;
    const d = decideIncoming(ev.frame, n.id, n.seen, ev.t);
    stats.maxSeenSize = Math.max(stats.maxSeenSize, n.seen.size);
    if (d.action !== 'deliver') {
      if (d.action === 'duplicate') {
        if (ev.frame.id === target.id) stats.duplicatesHeard++;
        const p = pending.get(key);
        if (p && !p.cancelled) {
          p.copies++;
          if (p.copies >= p.cancelAt) {
            p.cancelled = true;
            if (ev.frame.id === target.id) stats.cancelled++;
          }
        }
      }
      continue;
    }
    if (ev.frame.id === target.id) {
      reachedSet.add(n.id);
      stats.maxHops = Math.max(stats.maxHops, startTtl - ev.frame.ttl + 1);
      stats.lastDeliveryMs = Math.max(stats.lastDeliveryMs, ev.t - t0Ms);
    }
    if (!d.relay) continue;
    const isForeign = !n.ownGroup;
    const plan = computeCrowdRelayPlan({
      ch: ev.frame.ch,
      isForeign,
      neighbourCount: Math.min(n.heard, 1000),
      connectedLinks: n.links.length,
    });
    if (rnd() >= plan.probability) continue;
    if (!isForeign && !n.budget.allow(ev.frame.ch, ev.t)) {
      stats.budgetBlocked++;
      continue;
    }
    const delay = plan.minDelayMs + rnd() * (plan.maxDelayMs - plan.minDelayMs);
    pending.set(key, { copies: 0, cancelAt: plan.cancelAfterRelayCopies, cancelled: false });
    heap.push({ t: ev.t + delay, kind: 'tx', node: n.id, frame: d.relay, seq: seq++ });
  }
  const dist = hopDistances(nodes, target.from);
  // a frame with ttl T reaches T+1 hops (the last receiver gets ttl 0 and does not relay)
  for (let i = 1; i < dist.length; i++) if (dist[i]! > 0 && dist[i]! <= startTtl + 1) stats.reachableWithinTtl++;
  stats.reached = reachedSet.size - 1;
  return stats;
}
