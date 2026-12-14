/**
 * v11.3.0 crowd stress test: 500–1,000 simulated phones through the real relay pipeline
 * (dedup, TTL, probabilistic relay, copy suppression, relay budget, crowd tracker caps).
 */
import { buildCrowd, runFlood } from '../src/mesh/sim/crowdSim';
import { CrowdPeerTracker } from '../src/mesh/RelayPolicy';
import { SeenCache } from '../src/mesh/MeshProtocol';
import { DtnRelayCache, MAX_DTN_FRAMES } from '../src/mesh/DtnRelayCache';

const dense = { peers: 1000, areaM: 120, rangeM: 25, maxLinks: 8, seed: 11 };

describe('crowd stress — 1,000 phones, dense plaza', () => {
  const nodes = buildCrowd(dense);

  it('builds a bounded-degree crowd quickly', () => {
    expect(nodes).toHaveLength(1000);
    expect(Math.max(...nodes.map((n) => n.links.length))).toBeLessThanOrEqual(8);
    const avgHeard = nodes.reduce((s, n) => s + n.heard, 0) / nodes.length;
    expect(avgHeard).toBeGreaterThan(50); // genuinely dense
  });

  it('SOS reaches every phone reachable within its TTL, and never storms', () => {
    const st = runFlood(buildCrowd(dense), [{ from: 1, ch: 'sos', id: 'sos-1' }]);
    expect(st.reached).toBeGreaterThanOrEqual(st.reachableWithinTtl);
    expect(st.doubleSends).toBe(0);
    expect(st.transmissions).toBeLessThanOrEqual(1000);
    expect(st.maxHops).toBeLessThanOrEqual(7);
  });

  it('chat floods cover most reachable phones with far fewer transmissions than naive flooding', () => {
    const st = runFlood(buildCrowd(dense), [{ from: 1, ch: 'chat', id: 'chat-1' }]);
    expect(st.doubleSends).toBe(0);
    expect(st.maxHops).toBeLessThanOrEqual(5);
    expect(st.reached / st.reachableWithinTtl).toBeGreaterThan(0.9);
    expect(st.transmissions).toBeLessThan(st.reached); // probabilistic relay + suppression beat naive flood
  });

  it('100 concurrent senders: dedup holds, memory capped, run stays fast', () => {
    const t = Date.now();
    const sends = Array.from({ length: 100 }, (_, i) => ({ from: 1 + i * 9, ch: 'chat' as const, id: `m${i}`, atMs: i * 5 }));
    const st = runFlood(buildCrowd(dense), sends);
    expect(st.doubleSends).toBe(0);
    expect(st.maxSeenSize).toBeLessThanOrEqual(8000);
    expect(Date.now() - t).toBeLessThan(20_000);
  });

  it('500 phones in a sparse corridor still deliver along the line', () => {
    const st = runFlood(buildCrowd({ peers: 500, areaM: 400, rangeM: 30, maxLinks: 6, seed: 5 }), [
      { from: 1, ch: 'chat', id: 'c' },
    ]);
    expect(st.doubleSends).toBe(0);
    if (st.reachableWithinTtl > 0) expect(st.reached / st.reachableWithinTtl).toBeGreaterThan(0.85);
  });

  it('community relay of foreign frames stays bounded', () => {
    const st = runFlood(buildCrowd({ ...dense, ownGroupShare: 0.01 }), [{ from: 1, ch: 'chat', id: 'f' }]);
    expect(st.doubleSends).toBe(0);
    expect(st.transmissions).toBeLessThan(600);
  });
});

describe('caps under load', () => {
  it('crowd tracker caps at 1,000 peers and count() stays cheap', () => {
    const tr = new CrowdPeerTracker();
    for (let i = 0; i < 5000; i++) tr.note(`p${i}`, 1000 + i);
    expect(tr.count(7000)).toBe(1000);
    const t = Date.now();
    for (let i = 0; i < 100_000; i++) tr.count(7000 + (i % 500));
    expect(Date.now() - t).toBeLessThan(300);
  });

  it('seen cache never grows past its cap', () => {
    const s = new SeenCache(8000, 30 * 60_000);
    for (let i = 0; i < 50_000; i++) s.add(`f${i}`, i);
    expect(s.size).toBe(8000);
  });

  it('DTN carry cache stays at its cap and keeps SOS', () => {
    const c = new DtnRelayCache();
    c.add({ v: 2, id: 'sos', o: 1, ttl: 6, ch: 'sos', env: {} }, false, 0);
    for (let i = 0; i < 500; i++) c.add({ v: 2, id: `x${i}`, o: 2, ttl: 4, ch: 'chat', env: {} }, false, i);
    expect(c.size).toBeLessThanOrEqual(MAX_DTN_FRAMES);
    expect(c.due(600, 100).some((e) => e.frame.id === 'sos')).toBe(true);
  });
});

describe('v11.3 mesh hardening wins', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { retryIntervalMs, OUTBOX_RULES, RETRY_MAX_MS, retryJitterFraction } = require('../src/mesh/MeshProtocol');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { computeCrowdRelayPlan } = require('../src/mesh/RelayPolicy');

  it('outbox retries back off after 3 tries, capped with per-message jitter; SOS unchanged', () => {
    const base = { msgId: 'abc', ch: 'chat', body: {}, createdMs: 0, expiresMs: 0, attempts: 1, lastSentMs: 0, lastLinks: 1, recipients: [2], ackedBy: [], openRecipients: false };
    expect(retryIntervalMs({ ...base, attempts: 1 })).toBe(OUTBOX_RULES.retryMs);
    expect(retryIntervalMs({ ...base, attempts: 3 })).toBe(OUTBOX_RULES.retryMs);
    const j = 1 + retryJitterFraction('abc');
    expect(retryIntervalMs({ ...base, attempts: 4 })).toBe(Math.round(30_000 * j));
    expect(retryIntervalMs({ ...base, attempts: 50 })).toBe(Math.round(RETRY_MAX_MS * j));
    expect(retryIntervalMs({ ...base, ch: 'sos', attempts: 50 })).toBe(10_000);
    const fr = new Set(Array.from({ length: 200 }, (_, i) => retryJitterFraction(`m${i}`)));
    expect(fr.size).toBeGreaterThan(100);
    for (const f of fr) {
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(0.2);
    }
  });

  it('own-group relays on bounded links wait for 4 copies, foreign for 3', () => {
    expect(computeCrowdRelayPlan({ ch: 'chat', isForeign: false, neighbourCount: 80, connectedLinks: 8 }).cancelAfterRelayCopies).toBe(4);
    expect(computeCrowdRelayPlan({ ch: 'chat', isForeign: true, neighbourCount: 80, connectedLinks: 8 }).cancelAfterRelayCopies).toBe(3);
    expect(computeCrowdRelayPlan({ ch: 'sos', isForeign: false, neighbourCount: 80, connectedLinks: 8 }).cancelAfterRelayCopies).toBe(Infinity);
  });

  it('crowd tracker count() is throttled but still expires stale peers within ~1 s', () => {
    const tr = new CrowdPeerTracker(1000, 60_000);
    tr.note('a', 0);
    expect(tr.count(10)).toBe(1);
    expect(tr.count(60_500)).toBe(0); // >1 s since last prune → pruned
    tr.note('b', 61_000);
    tr.clear();
    expect(tr.count(61_001)).toBe(0);
  });
});
