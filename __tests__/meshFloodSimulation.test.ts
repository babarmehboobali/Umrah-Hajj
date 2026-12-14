/**
 * Review t386u: simulated 100 / 1000-node mesh under a foreign SOS + chat flood.
 * Each node runs the real ForeignRelayBudget + DtnRelayCache + a bounded seen-set, exactly as P2PMeshBridge
 * orders them (budget check BEFORE store / retransmit). Acceptance: bounded memory per node, bounded traffic,
 * and one legitimate own-group message still reaches every node of its group.
 */
import { ForeignRelayBudget, FOREIGN_SOS_GLOBAL_PER_WINDOW } from '@/mesh/RelayPolicy';
import { DtnRelayCache, MAX_DTN_FRAMES, MAX_FOREIGN_DTN_FRAMES } from '@/mesh/DtnRelayCache';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';

const SEEN_MAX = 2048;
interface SimNode {
  id: number;
  group: 'own' | 'other';
  budget: ForeignRelayBudget;
  dtn: DtnRelayCache;
  seen: Set<string>;
  sent: number;
  gotLegit: boolean;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function simulate(n: number, floodFrames: number) {
  const rand = rng(n);
  const nodes: SimNode[] = Array.from({ length: n }, (_, id) => ({
    id,
    group: id % 10 === 0 ? 'own' : 'other',
    budget: new ForeignRelayBudget(),
    dtn: new DtnRelayCache(),
    seen: new Set<string>(),
    sent: 0,
    gotLegit: false,
  }));
  // Ring (guarantees connectivity) + 2 random links per node.
  const adj: number[][] = nodes.map((_, i) => [(i + 1) % n, (i + n - 1) % n]);
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) {
    const j = Math.floor(rand() * n);
    if (j !== i) { adj[i]!.push(j); adj[j]!.push(i); }
  }
  const t0 = 1_000_000;
  const queue: Array<{ to: number; from: number; frame: WireFrame; own: boolean }> = [];
  const attacker = 1;
  for (let f = 0; f < floodFrames; f++) {
    // Rotating origins, alternating SOS / chat, one fake routing tag per frame.
    const frame = makeFrame(`flood${f}`.padEnd(16, '0'), 50_000 + f, f % 2 ? 'sos' : 'chat', { sealed: true }, 7);
    for (const to of adj[attacker]!) queue.push({ to, from: attacker, frame: { ...frame, rt: `g${f % 997}` }, own: false });
  }
  const legit = makeFrame('legit-own-group'.padEnd(16, '0'), 7, 'chat', { sealed: true }, 7);
  const start = 0; // node 0 is in the own group
  nodes[start]!.gotLegit = true;
  nodes[start]!.seen.add(legit.id);
  for (const to of adj[start]!) queue.unshift({ to, from: start, frame: legit, own: true });

  let deliveries = 0;
  while (queue.length) {
    const { to, from, frame, own } = queue.shift()!;
    deliveries++;
    const now = t0 + deliveries; // ~1 ms per radio delivery: budget windows roll as the flood plays out
    const node = nodes[to]!;
    if (node.seen.has(frame.id)) continue;
    node.seen.add(frame.id);
    if (node.seen.size > SEEN_MAX) node.seen.delete(node.seen.values().next().value as string);
    if (own) node.gotLegit = true;
    const isForeign = !own || node.group !== 'own';
    if (isForeign) {
      // Same order as P2PMeshBridge: budget (dry) → store → relay pays the budget.
      if (!node.budget.wouldAllow(frame.ch, frame.o, 200, now, { neighbourId: `n${from}`, groupHash: frame.rt ?? null })) continue;
      node.dtn.add(frame, true, now);
      if (!node.budget.allow(frame.ch, frame.o, 200, now, { neighbourId: `n${from}`, groupHash: frame.rt ?? null })) continue;
    } else {
      node.dtn.add(frame, false, now);
    }
    node.sent++;
    for (const nb of adj[to]!) if (nb !== from) queue.push({ to: nb, from: to, frame, own });
  }
  return { nodes, deliveries, adj };
}

describe.each([100, 1000])('%i-node flood', (n) => {
  const floodFrames = 5_000;
  const { nodes, deliveries, adj } = simulate(n, floodFrames);

  test('memory stays bounded on every node', () => {
    for (const node of nodes) {
      expect(node.dtn.size).toBeLessThanOrEqual(MAX_DTN_FRAMES);
      expect(node.seen.size).toBeLessThanOrEqual(SEEN_MAX);
    }
    const foreignMax = Math.max(...nodes.map((x) => x.dtn.due(2_000_000, 1000).filter((e) => e.isForeign).length));
    expect(foreignMax).toBeLessThanOrEqual(MAX_FOREIGN_DTN_FRAMES);
  });

  test('traffic is bounded: relays per node stay within the per-window budgets over the run', () => {
    const windows = Math.ceil(deliveries / 10_000) + 1; // 10 s windows at 1 ms per delivery
    const perNodeCap = windows * (12 + FOREIGN_SOS_GLOBAL_PER_WINDOW) + 1;
    for (const node of nodes) expect(node.sent).toBeLessThanOrEqual(perNodeCap);
    const degreeSum = adj.reduce((a, l) => a + l.length, 0);
    expect(deliveries).toBeLessThanOrEqual(floodFrames * adj[1]!.length + degreeSum * perNodeCap);
    // Without budgets a 7-hop flood would be ~floodFrames × n relays; the mesh carries a small fraction of that.
    expect(nodes.reduce((a, x) => a + x.sent, 0)).toBeLessThan(floodFrames * n * 0.05);
  });

  test('the legitimate message still gets through the flood', () => {
    // Own-group nodes relay it outside the foreign budget; foreign nodes give it the same fair share as any group,
    // so a 5,000-frame flood with rotating origins cannot black it out.
    const reached = nodes.filter((x) => x.gotLegit).length;
    expect(reached / n).toBeGreaterThanOrEqual(0.95);
    const own = nodes.filter((x) => x.group === 'own');
    expect(own.filter((x) => x.gotLegit).length / own.length).toBeGreaterThanOrEqual(0.95);
  });
});
