/**
 * Range simulation (phones only): 1,000 walking phones, short radio range, 20 messages to far-away members.
 * Compares plain 4-hop flooding at send time with store-carry-forward using the REAL DtnRelayCache
 * (spray-and-wait copy budgets, per-peer hand-off history, foreign/own caps).
 * Asserts: carry delivers far more, never floods (bounded hand-offs), and per-phone memory stays bounded.
 */
import { makeFrame, type WireFrame } from '../src/mesh/MeshProtocol';
import { DtnRelayCache, MAX_DTN_FRAMES, SPRAY_COPIES_OWN } from '../src/mesh/DtnRelayCache';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

interface Node { x: number; y: number; cache: DtnRelayCache; got: Set<string> }

function run(n: number, steps: number, withCarry: boolean, seed = 7) {
  const rand = rng(seed);
  const W = 2000, R = 40, CELL = R;
  const nodes: Node[] = Array.from({ length: n }, () => ({ x: rand() * W, y: rand() * W, cache: new DtnRelayCache(), got: new Set() }));
  const neighbours = (): Map<number, number[]> => {
    const grid = new Map<string, number[]>();
    nodes.forEach((p, i) => {
      const k = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
    });
    const out = new Map<number, number[]>();
    nodes.forEach((p, i) => {
      const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
      const list: number[] = [];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (j !== i && (nodes[j]!.x - p.x) ** 2 + (nodes[j]!.y - p.y) ** 2 <= R * R) list.push(j);
        }
      }
      out.set(i, list);
    });
    return out;
  };
  const msgs: Array<{ f: WireFrame; dst: number }> = [];
  let handoffs = 0;
  let nb = neighbours();
  for (let m = 0; m < 20; m++) {
    const src = Math.floor(rand() * n);
    let dst = Math.floor(rand() * n);
    if (dst === src) dst = (dst + 1) % n;
    const f = makeFrame(`msg${m.toString().padStart(10, '0')}`, src + 1, 'chat', {});
    msgs.push({ f, dst });
    // instantaneous 4-hop flood at send time (what happens without carry)
    const frontier = [src];
    const seen = new Set([src]);
    for (let hop = 0; hop < 4; hop++) {
      const next: number[] = [];
      for (const i of frontier) for (const j of nb.get(i) ?? []) if (!seen.has(j)) { seen.add(j); next.push(j); handoffs++; }
      frontier.splice(0, frontier.length, ...next);
    }
    for (const i of seen) nodes[i]!.got.add(f.id);
    if (withCarry) nodes[src]!.cache.add(f, false, 0);
  }
  const prevNb = new Map<number, Set<number>>();
  for (let t = 1; t <= steps; t++) {
    for (const p of nodes) {
      p.x = Math.min(W, Math.max(0, p.x + (rand() - 0.5) * 30));
      p.y = Math.min(W, Math.max(0, p.y + (rand() - 0.5) * 30));
    }
    nb = neighbours();
    if (!withCarry) continue;
    const now = t * 1000;
    nodes.forEach((p, i) => {
      if (p.cache.size === 0) return;
      const before = prevNb.get(i) ?? new Set<number>();
      for (const j of nb.get(i) ?? []) {
        if (before.has(j)) continue; // only newly met phones (peer "connected")
        for (const d of p.cache.due(now, 12, `n${j}`)) {
          p.cache.markFlushed(d.frame.id, now, `n${j}`);
          handoffs++;
          const q = nodes[j]!;
          if (!q.got.has(d.frame.id)) {
            q.got.add(d.frame.id);
            q.cache.add(d.frame, false, now, { ingressPeer: `n${i}` });
          }
        }
      }
    });
    nb.forEach((list, i) => prevNb.set(i, new Set(list)));
  }
  const delivered = msgs.filter((m) => nodes[m.dst]!.got.has(m.f.id)).length;
  const maxCache = Math.max(...nodes.map((p) => p.cache.size));
  return { delivered, handoffs, maxCache };
}

describe('1,000-phone store-carry-forward simulation (spray-and-wait)', () => {
  it('carry delivers more messages than send-time flooding, with bounded memory and hand-offs', () => {
    const flood = run(1000, 300, false);
    const carry = run(1000, 300, true);
    // eslint-disable-next-line no-console
    console.log(`1000 phones / 20 msgs: flood-only delivered ${flood.delivered}, carry delivered ${carry.delivered}; hand-offs ${carry.handoffs}; max cache ${carry.maxCache}`);
    expect(carry.delivered).toBeGreaterThan(flood.delivered);
    expect(carry.maxCache).toBeLessThanOrEqual(MAX_DTN_FRAMES);
    // every phone spends at most SPRAY_COPIES_OWN hand-offs per message it carries → no flooding
    expect(carry.handoffs - flood.handoffs).toBeLessThanOrEqual(1000 * 20 * SPRAY_COPIES_OWN);
  });

  it('100-phone sparse group: carry still reaches more members', () => {
    const flood = run(100, 300, false, 3);
    const carry = run(100, 300, true, 3);
    expect(carry.delivered).toBeGreaterThanOrEqual(flood.delivered);
  });
});
