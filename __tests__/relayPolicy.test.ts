import {
  BEACON_RELAY_EVERY_MS,
  BEACON_RELAY_SOS_EVERY_MS,
  DIRECT_BEACON_FRESH_MS,
  RelayBudget,
  acceptRelayedBeacon,
  channelPriority,
  isBeaconRelayBody,
  relayBatteryTier,
  resolveDutyCycleMode,
  shouldRelayBeacon,
  shouldRelayChannel,
  sortByRelayPriority,
} from '@/mesh/RelayPolicy';
import {
  BEACON_RELAY_TTL,
  DEFAULT_TTL,
  MAX_TTL,
  SOS_TTL,
  SeenCache,
  decideIncoming,
  encodeFrame,
  hopsTravelled,
  initialTtlFor,
  makeFrame,
  parseFrame,
} from '@/mesh/MeshProtocol';

describe('v11.2 TTL per channel', () => {
  it('SOS and SOS-cancel start with 6 hops, beacon relays with 2, everything else stays at 4', () => {
    expect(DEFAULT_TTL).toBe(4);
    expect(SOS_TTL).toBe(6);
    expect(MAX_TTL).toBe(6);
    expect(initialTtlFor('sos')).toBe(6);
    expect(initialTtlFor('sos_cancel')).toBe(6);
    expect(initialTtlFor('beacon_relay')).toBe(BEACON_RELAY_TTL);
    expect(initialTtlFor('chat')).toBe(4);
    expect(makeFrame('frame_sos_0001', 7, 'sos', {}).ttl).toBe(6);
    expect(makeFrame('frame_chat_001', 7, 'chat', {}).ttl).toBe(4);
  });

  it('a non-SOS frame cannot be made or accepted with more than 4 hops', () => {
    expect(makeFrame('frame_chat_002', 7, 'chat', {}, 9).ttl).toBe(4);
    const forged = parseFrame(JSON.stringify({ v: 2, id: 'frame_chat_003', o: 7, ttl: 6, ch: 'chat', env: {} }));
    expect(forged?.ttl).toBe(4);
    const sos = parseFrame(JSON.stringify({ v: 2, id: 'frame_sos_0002', o: 7, ttl: 9, ch: 'sos', env: {} }));
    expect(sos?.ttl).toBe(6);
  });

  it('chat frames are byte-identical to v11.1 (no t0 field), SOS frames carry t0 for hop counting', () => {
    expect(encodeFrame(makeFrame('frame_chat_004', 7, 'chat', {}))).not.toContain('t0');
    const sos = makeFrame('frame_sos_0003', 7, 'sos', {});
    expect(sos.t0).toBe(6);
    expect(hopsTravelled(sos)).toBe(1);
    const relayed = decideIncoming(sos, 9, new SeenCache(), 1).relay;
    expect(relayed?.ttl).toBe(5);
    expect(relayed && hopsTravelled(relayed)).toBe(2);
    // An SOS relayed by a v11.1 phone loses t0 and is clamped to 4: still a sane hop count.
    expect(hopsTravelled({ ttl: 3 })).toBe(2);
  });

  it('parseFrame keeps a valid t0 and drops an impossible one', () => {
    const ok = parseFrame(JSON.stringify({ v: 2, id: 'frame_sos_0004', o: 7, ttl: 4, t0: 6, ch: 'sos', env: {} }));
    expect(ok?.t0).toBe(6);
    const bad = parseFrame(JSON.stringify({ v: 2, id: 'frame_sos_0005', o: 7, ttl: 4, t0: 2, ch: 'sos', env: {} }));
    expect(bad?.t0).toBeUndefined();
    const tooBig = parseFrame(JSON.stringify({ v: 2, id: 'frame_chat_005', o: 7, ttl: 4, t0: 6, ch: 'chat', env: {} }));
    expect(tooBig?.t0).toBeUndefined();
  });

  it('an SOS floods 6 hops then stops', () => {
    let frame = makeFrame<unknown>('frame_sos_0006', 7, 'sos', {});
    let hops = 0;
    for (let node = 100; node < 120; node++) {
      const d = decideIncoming(frame, node, new SeenCache(), 1);
      if (!d.relay) break;
      frame = d.relay;
      hops++;
    }
    expect(hops).toBe(6);
  });
});

describe('relay priority', () => {
  it('ranks SOS first and cosmetic traffic last', () => {
    expect(channelPriority('sos')).toBe(0);
    expect(channelPriority('sos_cancel')).toBe(0);
    expect(channelPriority('ack')).toBe(1);
    expect(channelPriority('chat')).toBe(1);
    expect(channelPriority('voice')).toBe(2);
    expect(channelPriority('photo')).toBe(2);
    expect(channelPriority('typing')).toBe(3);
    expect(channelPriority('avatar')).toBe(3);
  });

  it('sorts a relay queue by priority, then age', () => {
    const q = sortByRelayPriority([
      { ch: 'typing' as const, queuedMs: 1 },
      { ch: 'chat' as const, queuedMs: 5 },
      { ch: 'sos' as const, queuedMs: 9 },
      { ch: 'chat' as const, queuedMs: 2 },
    ]);
    expect(q.map((x) => `${x.ch}@${x.queuedMs}`)).toEqual(['sos@9', 'chat@2', 'chat@5', 'typing@1']);
  });

  it('the relay budget caps a crowd but never blocks SOS', () => {
    const b = new RelayBudget(3, 10_000);
    expect(b.allow('chat', 0)).toBe(true);
    expect(b.allow('chat', 1)).toBe(true);
    expect(b.allow('hello', 2)).toBe(true);
    expect(b.allow('chat', 3)).toBe(false);
    expect(b.allow('sos', 4)).toBe(true);
    expect(b.allow('sos_cancel', 5)).toBe(true);
    expect(b.allow('chat', 10_001)).toBe(true);
  });
});

describe('low-battery relay shedding', () => {
  it('classifies battery tiers (charging = normal)', () => {
    expect(relayBatteryTier(80)).toBe('normal');
    expect(relayBatteryTier(29)).toBe('low');
    expect(relayBatteryTier(14)).toBe('critical');
    expect(relayBatteryTier(5, true)).toBe('normal');
    expect(relayBatteryTier(Number.NaN)).toBe('normal');
  });

  it('normal battery relays everything', () => {
    for (const ch of ['chat', 'voice', 'photo', 'typing', 'avatar', 'sos'] as const) {
      expect(shouldRelayChannel(ch, { batteryPct: 80 })).toBe(true);
    }
  });

  // B3.4 DF-6 (owner decision 1): 40 % is a hard floor for all relaying, SOS and ack included, also while charging and
  // with an SOS active. The older shedding tiers (< 30 % keep chat/ack/SOS, < 15 % SOS and ack only) can no longer apply.
  it('below 40 % nothing is relayed (was: low battery kept chat, acks and SOS)', () => {
    for (const ctx of [{ batteryPct: 20 }, { batteryPct: 39, charging: true }, { batteryPct: 35, sosActive: true }]) {
      for (const ch of ['sos', 'sos_cancel', 'ack', 'chat', 'beacon_relay', 'voice', 'photo', 'typing', 'avatar'] as const) {
        expect(shouldRelayChannel(ch, ctx)).toBe(false);
      }
    }
  });

  it('below 40 % nothing is relayed even with an SOS active (was: critical battery relayed SOS and acks)', () => {
    const ctx = { batteryPct: 10 };
    expect(shouldRelayChannel('sos', ctx)).toBe(false);
    expect(shouldRelayChannel('sos_cancel', ctx)).toBe(false);
    expect(shouldRelayChannel('ack', ctx)).toBe(false);
    expect(shouldRelayChannel('chat', { ...ctx, sosActive: true })).toBe(false);
    expect(shouldRelayChannel('sos', { batteryPct: 40 })).toBe(true);
    expect(shouldRelayChannel('voice', { batteryPct: 40 })).toBe(true);
  });
});

describe('beacon relay', () => {
  const ctx = { batteryPct: 80 };
  it('relays a directly heard member at most every 10 s (SOS every 3 s), never ourselves', () => {
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: false, nowMs: 0, lastRelayedMs: undefined, ctx })).toBe(true);
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: false, nowMs: BEACON_RELAY_EVERY_MS - 1, lastRelayedMs: 0, ctx })).toBe(false);
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: false, nowMs: BEACON_RELAY_EVERY_MS, lastRelayedMs: 0, ctx })).toBe(true);
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: true, nowMs: BEACON_RELAY_SOS_EVERY_MS, lastRelayedMs: 0, ctx })).toBe(true);
    expect(shouldRelayBeacon({ senderId: 7, selfId: 7, isSos: true, nowMs: 0, lastRelayedMs: undefined, ctx })).toBe(false);
  });

  it('B3.4 DF-6: below 40 % no beacon is relayed, SOS beacons included (was: critical battery kept SOS beacons)', () => {
    const low = { batteryPct: 8 };
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: false, nowMs: 0, lastRelayedMs: undefined, ctx: low })).toBe(false);
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: true, nowMs: 0, lastRelayedMs: undefined, ctx: low })).toBe(false);
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: true, nowMs: 0, lastRelayedMs: undefined, ctx: { batteryPct: 39, charging: true } })).toBe(false);
    expect(shouldRelayBeacon({ senderId: 5, selfId: 7, isSos: true, nowMs: 0, lastRelayedMs: undefined, ctx: { batteryPct: 40 } })).toBe(true);
  });

  it('a relayed beacon is used only if we do not hear the member directly', () => {
    expect(acceptRelayedBeacon(5, 7, undefined, 1000)).toBe(true);
    expect(acceptRelayedBeacon(5, 7, 1000, 1000 + DIRECT_BEACON_FRESH_MS)).toBe(false);
    expect(acceptRelayedBeacon(5, 7, 1000, 1001 + DIRECT_BEACON_FRESH_MS)).toBe(true);
    expect(acceptRelayedBeacon(7, 7, undefined, 1000)).toBe(false);
  });

  it('validates the beacon_relay body', () => {
    expect(isBeaconRelayBody({ b: 'AAECAwQFBgcICQoLDA0ODw==', r: -70 })).toBe(true);
    expect(isBeaconRelayBody({ b: '', r: -70 })).toBe(false);
    expect(isBeaconRelayBody({ b: 'x'.repeat(65), r: -70 })).toBe(false);
    expect(isBeaconRelayBody({ b: 'AAEC', r: 'x' })).toBe(false);
    expect(isBeaconRelayBody(null)).toBe(false);
  });
});

describe('max_range duty cycle', () => {
  it('without the user choice the adaptive mode is kept', () => {
    expect(resolveDutyCycleMode({ adaptive: 'eco_4s', maxRangeEnabled: false, batteryPct: 90, sosActive: false })).toBe('eco_4s');
    expect(resolveDutyCycleMode({ adaptive: 'high_alert_1s', maxRangeEnabled: false, batteryPct: 90, sosActive: true })).toBe('high_alert_1s');
  });

  it('max range wins over eco, and steps down below 15 % unless SOS or charging', () => {
    expect(resolveDutyCycleMode({ adaptive: 'eco_4s', maxRangeEnabled: true, batteryPct: 60, sosActive: false })).toBe('max_range');
    expect(resolveDutyCycleMode({ adaptive: 'eco_4s', maxRangeEnabled: true, batteryPct: 15, sosActive: false })).toBe('max_range');
    expect(resolveDutyCycleMode({ adaptive: 'eco_4s', maxRangeEnabled: true, batteryPct: 14, sosActive: false })).toBe('high_alert_1s');
    expect(resolveDutyCycleMode({ adaptive: 'eco_4s', maxRangeEnabled: true, batteryPct: 5, sosActive: true })).toBe('max_range');
    expect(resolveDutyCycleMode({ adaptive: 'eco_4s', maxRangeEnabled: true, batteryPct: 5, sosActive: false, charging: true })).toBe('max_range');
  });
});

import {
  CROWD_TRACKER_MAX_PEERS,
  CrowdPeerTracker,
  ForeignRelayBudget,
  computeCrowdRelayPlan,
  estimateWireFrameBytes,
  isValidForeignEnvelopeShape,
  shouldRelayForeignChannel,
} from '@/mesh/RelayPolicy';

describe('v11.2 community relay policy & anti-abuse budgets', () => {
  it('enforces community relay switch and battery tiers for foreign frames', () => {
    expect(shouldRelayForeignChannel('sos', { batteryPct: 90, communityRelayEnabled: false })).toBe(false);
    expect(shouldRelayForeignChannel('chat', { batteryPct: 90, communityRelayEnabled: false })).toBe(false);

    // B3.4 DF-6 (owner decision 1): below 40 % nothing, SOS included, also while charging (was: < 15 % off unless
    // charging; 15..29 % SOS / SOS-cancel only).
    expect(shouldRelayForeignChannel('sos', { batteryPct: 14, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { batteryPct: 10, charging: true, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { batteryPct: 20, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('sos_cancel', { batteryPct: 39, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('chat', { batteryPct: 20, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('ack', { batteryPct: 20, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { batteryPct: 40, communityRelayEnabled: true })).toBe(true);

    // Normal battery (>= 30%): allows chat/ack/voice/hello/beacon_relay, never photo/typing/avatar
    expect(shouldRelayForeignChannel('chat', { batteryPct: 50, communityRelayEnabled: true })).toBe(true);
    expect(shouldRelayForeignChannel('voice', { batteryPct: 50, communityRelayEnabled: true })).toBe(true);
    expect(shouldRelayForeignChannel('photo', { batteryPct: 50, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('typing', { batteryPct: 50, communityRelayEnabled: true })).toBe(false);
    expect(shouldRelayForeignChannel('avatar', { batteryPct: 50, communityRelayEnabled: true })).toBe(false);
  });

  it('validates foreign envelope shape without decrypting', () => {
    const now = 1_700_000_000_000;
    const goodEnv = {
      nonceHex: 'a'.repeat(24),
      senderId: 42,
      timestampMs: now - 5_000,
      ciphertextBase64: 'YWJjZGVm',
      signatureHex: 'b'.repeat(64),
    };
    const goodFrame = makeFrame('frame_f_0001', 42, 'chat', goodEnv);
    expect(isValidForeignEnvelopeShape(goodFrame, now)).toBe(true);
    expect(estimateWireFrameBytes(goodFrame)).toBeGreaterThan(256);

    // Mismatched senderId vs frame.o
    expect(isValidForeignEnvelopeShape(makeFrame('frame_f_0002', 99, 'chat', goodEnv), now)).toBe(false);
    // Oversized ciphertext
    expect(
      isValidForeignEnvelopeShape(
        makeFrame('frame_f_0003', 42, 'chat', { ...goodEnv, ciphertextBase64: 'A'.repeat(20_000) }),
        now,
      ),
    ).toBe(false);
    // Skewed timestamp > 24h
    expect(
      isValidForeignEnvelopeShape(
        makeFrame('frame_f_0004', 42, 'chat', { ...goodEnv, timestampMs: now + 25 * 3600_000 }),
        now,
      ),
    ).toBe(false);
    // Invalid signature hex
    expect(
      isValidForeignEnvelopeShape(
        makeFrame('frame_f_0005', 42, 'chat', { ...goodEnv, signatureHex: 'not-hex' }),
        now,
      ),
    ).toBe(false);
  });

  it('enforces foreign frame cap, byte cap, per-origin cap, bounded LRU, and SOS priority', () => {
    const budget = new ForeignRelayBudget();
    const now = 10_000;

    // Per-origin cap (4 frames in 10s)
    for (let i = 0; i < 4; i++) {
      expect(budget.allow('chat', 101, 300, now + i)).toBe(true);
    }
    expect(budget.allow('chat', 101, 300, now + 10)).toBe(false);

    // SOS bypasses non-SOS caps
    expect(budget.allow('sos', 101, 400, now + 11)).toBe(true);

    // Global frame cap across multiple origins (12 total non-SOS frames)
    let origin = 200;
    let count = 4;
    while (count < 12) {
      expect(budget.allow('chat', origin++, 200, now + 20)).toBe(true);
      count++;
    }
    expect(budget.usedFrames).toBe(12);
    expect(budget.allow('chat', 999, 200, now + 21)).toBe(false);
    // SOS still passes even when non-SOS frame budget is full
    expect(budget.allow('sos', 999, 300, now + 22)).toBe(true);

    // Byte cap check in fresh window (24,576 bytes)
    const byteBudget = new ForeignRelayBudget();
    expect(byteBudget.allow('voice', 1, 10_000, 50_000)).toBe(true);
    expect(byteBudget.allow('voice', 2, 10_000, 50_001)).toBe(true);
    expect(byteBudget.allow('voice', 3, 5_000, 50_002)).toBe(false);

    // Bounded origin tracking at 1,500+ distinct origins
    const crowdBudget = new ForeignRelayBudget();
    for (let i = 1; i <= 1_500; i++) {
      crowdBudget.allow('chat', i, 120, 100_000 + i * 20);
    }
    expect(crowdBudget.trackedOriginsCount).toBeLessThanOrEqual(1000);
  });

  it('bounds CrowdPeerTracker and SeenCache at 1,000+ crowd scale', () => {
    const tracker = new CrowdPeerTracker(CROWD_TRACKER_MAX_PEERS, 60_000);
    for (let i = 0; i < 1_500; i++) {
      tracker.note(`peer_${i}`, 1_000 + i);
    }
    expect(tracker.count(2_500)).toBeLessThanOrEqual(CROWD_TRACKER_MAX_PEERS);
    // All expire after TTL
    expect(tracker.count(70_000)).toBe(0);

    const seen = new SeenCache(8_000, 30 * 60_000);
    for (let i = 0; i < 10_000; i++) {
      seen.add(`frame_${i}`, 1_000 + i);
    }
    expect(seen.size).toBe(8_000);
    // Oldest evicted, newest still remembered
    expect(seen.has('frame_0', 12_000)).toBe(false);
    expect(seen.has('frame_9999', 12_000)).toBe(true);
  });

  it('scales relay probability down in dense crowds while keeping SOS immediate and reliable', () => {
    const sosPlan = computeCrowdRelayPlan({ ch: 'sos', isForeign: true, neighbourCount: 250 });
    expect(sosPlan).toEqual({
      probability: 1,
      minDelayMs: 0,
      maxDelayMs: 0,
      cancelAfterRelayCopies: Number.POSITIVE_INFINITY,
    });

    const sparseOwn = computeCrowdRelayPlan({ ch: 'chat', isForeign: false, neighbourCount: 4 });
    expect(sparseOwn.probability).toBe(1);
    expect(sparseOwn.minDelayMs).toBe(0);

    const sparseForeign = computeCrowdRelayPlan({ ch: 'chat', isForeign: true, neighbourCount: 4 });
    expect(sparseForeign.probability).toBe(1);
    expect(sparseForeign.minDelayMs).toBeGreaterThanOrEqual(25);

    const denseForeign = computeCrowdRelayPlan({ ch: 'chat', isForeign: true, neighbourCount: 100 });
    expect(denseForeign.probability).toBeLessThan(0.5);
    expect(denseForeign.probability).toBeGreaterThanOrEqual(0.14);
    expect(denseForeign.minDelayMs).toBeGreaterThanOrEqual(60);
    expect(denseForeign.cancelAfterRelayCopies).toBe(2);
  });
});

describe('v11.2 multi-group crowd simulations (100 and 1,000+ phones)', () => {
  type SimNode = {
    id: number;
    group: number;
    x: number;
    y: number;
    batteryPct: number;
    nearbyCount: number;
    neighbors: number[];
    foreignLinks: number;
    ownLinks: number;
    seen: SeenCache;
    budget: ForeignRelayBudget;
    receivedFrames: Set<string>;
  };

  function makeRng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function buildCrowdTopology(opts: {
    nodeCount: number;
    groupCount: number;
    width: number;
    height: number;
    radioRange: number;
    maxOwnLinks: number;
    maxForeignLinks: number;
    seed: number;
  }): SimNode[] {
    const rand = makeRng(opts.seed);
    const nodes: SimNode[] = [];
    const cols = Math.ceil(Math.sqrt(opts.nodeCount * (opts.width / opts.height)));
    const rows = Math.ceil(opts.nodeCount / cols);
    for (let i = 0; i < opts.nodeCount; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = ((col + 0.15 + rand() * 0.7) / cols) * opts.width;
      const y = ((row + 0.15 + rand() * 0.7) / rows) * opts.height;
      nodes.push({
        id: 1000 + i,
        group: i % opts.groupCount,
        x,
        y,
        batteryPct: 20 + Math.floor(rand() * 80),
        nearbyCount: 0,
        neighbors: [],
        foreignLinks: 0,
        ownLinks: 0,
        seen: new SeenCache(8_000, 30 * 60_000),
        budget: new ForeignRelayBudget(),
        receivedFrames: new Set(),
      });
    }

    // Build bounded autonomous links (mimicking MAX_GATT_CLIENT_LINKS=7, MAX_FOREIGN=3 + Nearby)
    const r2 = opts.radioRange * opts.radioRange;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!;
      const nearbySame: number[] = [];
      const nearbyForeign: number[] = [];
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const b = nodes[j]!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy <= r2) {
          if (a.group === b.group) nearbySame.push(j);
          else nearbyForeign.push(j);
        }
      }
      a.nearbyCount = nearbySame.length + nearbyForeign.length;
      for (const j of nearbySame.slice(0, opts.maxOwnLinks)) {
        if (!a.neighbors.includes(j)) a.neighbors.push(j);
        if (!nodes[j]!.neighbors.includes(i)) nodes[j]!.neighbors.push(i);
        a.ownLinks++;
      }
      const step = Math.max(1, Math.floor(nearbyForeign.length / Math.max(1, opts.maxForeignLinks)));
      for (let k = 0; k < nearbyForeign.length && a.foreignLinks < opts.maxForeignLinks; k += step) {
        const j = nearbyForeign[k]!;
        if (!a.neighbors.includes(j)) a.neighbors.push(j);
        if (!nodes[j]!.neighbors.includes(i)) nodes[j]!.neighbors.push(i);
        a.foreignLinks++;
      }
    }
    return nodes;
  }

  function simulateBroadcast(opts: {
    nodes: SimNode[];
    originIdx: number;
    ch: 'chat' | 'sos';
    frameId: string;
    seed: number;
    nowStartMs?: number;
  }): { transmissions: number; reached: number; reachedTarget: boolean; targetIdx: number } {
    const rand = makeRng(opts.seed);
    const nodes = opts.nodes;
    const origin = nodes[opts.originIdx]!;
    const nowStart = opts.nowStartMs ?? 10_000;

    // Pick a same-group target 3-4 hops away for chat or 4-6 hops for sos via BFS
    const dist = new Array(nodes.length).fill(-1);
    const q: number[] = [opts.originIdx];
    dist[opts.originIdx] = 0;
    for (let head = 0; head < q.length; head++) {
      const u = q[head]!;
      if (opts.ch === "chat" && u !== opts.originIdx && nodes[u]!.group !== origin.group && nodes[u]!.batteryPct < 30) continue;
      for (const v of nodes[u]!.neighbors) {
        if (dist[v] === -1) {
          dist[v] = dist[u]! + 1;
          q.push(v);
        }
      }
    }
    const desiredMaxHop = opts.ch === 'sos' ? 6 : 4;
    const desiredMinHop = opts.ch === 'sos' ? 4 : 3;
    let targetIdx = opts.originIdx;
    for (let i = 0; i < nodes.length; i++) {
      if (i !== opts.originIdx && nodes[i]!.group === origin.group && dist[i]! >= desiredMinHop && dist[i]! <= desiredMaxHop) {
        targetIdx = i;
        if (dist[i]! === desiredMaxHop) break;
      }
    }

    const baseEnv = {
      nonceHex: 'a'.repeat(24),
      senderId: origin.id,
      timestampMs: nowStart,
      ciphertextBase64: 'ZW5jcnlwdGVkX3BheWxvYWQ=',
      signatureHex: 'b'.repeat(64),
    };
    const rootFrame = makeFrame(opts.frameId, origin.id, opts.ch, baseEnv);

    type Event = { timeMs: number; toIdx: number; frame: ReturnType<typeof makeFrame> };
    const events: Event[] = [];
    const pending = new Map<
      number,
      { fireAtMs: number; sourceTtl: number; copies: number; cancelAfter: number; frame: ReturnType<typeof makeFrame>; cancelled: boolean }
    >();

    origin.seen.add(rootFrame.id, nowStart);
    origin.receivedFrames.add(rootFrame.id);
    let transmissions = 1;
    for (const nb of origin.neighbors) {
      events.push({ timeMs: nowStart + 5, toIdx: nb, frame: rootFrame });
    }

    const processRelay = (nodeIdx: number, nowMs: number, frame: ReturnType<typeof makeFrame>) => {
      transmissions++;
      for (const nb of nodes[nodeIdx]!.neighbors) {
        events.push({ timeMs: nowMs + 4, toIdx: nb, frame });
      }
    };

    let cursor = 0;
    while (cursor < events.length || pending.size > 0) {
      events.sort((a, b) => a.timeMs - b.timeMs);
      let nextPendingIdx = -1;
      let nextPendingTime = Number.POSITIVE_INFINITY;
      for (const [idx, p] of pending.entries()) {
        if (!p.cancelled && p.fireAtMs < nextPendingTime) {
          nextPendingTime = p.fireAtMs;
          nextPendingIdx = idx;
        }
      }
      const nextEventTime = cursor < events.length ? events[cursor]!.timeMs : Number.POSITIVE_INFINITY;

      if (nextPendingTime <= nextEventTime && nextPendingIdx !== -1) {
        const p = pending.get(nextPendingIdx)!;
        pending.delete(nextPendingIdx);
        if (!p.cancelled) processRelay(nextPendingIdx, p.fireAtMs, p.frame);
        continue;
      }

      if (cursor >= events.length) break;
      const ev = events[cursor++]!;
      const node = nodes[ev.toIdx]!;
      const isForeign = origin.group !== node.group;

      const pend = pending.get(ev.toIdx);
      if (pend && !pend.cancelled && ev.frame.ttl < pend.sourceTtl) {
        pend.copies++;
        if (pend.copies >= pend.cancelAfter) {
          pend.cancelled = true;
          pending.delete(ev.toIdx);
        }
      }

      const d = decideIncoming(ev.frame, node.id, node.seen, ev.timeMs);
      if (d.action !== 'deliver') continue;
      if (!isForeign) node.receivedFrames.add(ev.frame.id);
      if (!d.relay) continue;

      if (isForeign) {
        if (!isValidForeignEnvelopeShape(ev.frame, ev.timeMs)) continue;
        if (!shouldRelayForeignChannel(ev.frame.ch, { batteryPct: node.batteryPct, communityRelayEnabled: true })) continue;
        if (!node.budget.allow(ev.frame.ch, ev.frame.o, estimateWireFrameBytes(ev.frame), ev.timeMs)) continue;
      }

      const plan = computeCrowdRelayPlan({
        ch: opts.ch,
        isForeign,
        neighbourCount: node.nearbyCount,
        connectedLinks: node.neighbors.length,
      });
      if (rand() > plan.probability) continue;
      const delayMs =
        plan.maxDelayMs <= plan.minDelayMs
          ? plan.minDelayMs
          : Math.round(plan.minDelayMs + rand() * (plan.maxDelayMs - plan.minDelayMs));

      if (delayMs === 0) {
        processRelay(ev.toIdx, ev.timeMs, d.relay);
      } else {
        pending.set(ev.toIdx, {
          fireAtMs: ev.timeMs + delayMs,
          sourceTtl: ev.frame.ttl,
          copies: 0,
          cancelAfter: plan.cancelAfterRelayCopies,
          frame: d.relay,
          cancelled: false,
        });
      }
    }

    const reached = nodes.filter((n) => n.receivedFrames.has(rootFrame.id)).length;
    return {
      transmissions,
      reached,
      reachedTarget: nodes[targetIdx]!.receivedFrames.has(rootFrame.id),
      targetIdx,
    };
  }

  it('simulates ~100 phones in 10 groups around the Kaaba: delivers 4-hop chat and 6-hop SOS without storming', () => {
    const nodes = buildCrowdTopology({
      nodeCount: 100,
      groupCount: 10,
      width: 220,
      height: 80,
      radioRange: 55,
      maxOwnLinks: 5,
      maxForeignLinks: 3,
      seed: 11201,
    });

    for (let i = 0; i < nodes.length; i++) {
      nodes[i]!.batteryPct = i % 5 === 0 ? 22 : 75;
    }

    const chatRes = simulateBroadcast({
      nodes,
      originIdx: 0,
      ch: 'chat',
      frameId: 'sim100_chat_1',
      seed: 20261,
    });
    expect(chatRes.reachedTarget).toBe(true);
    expect(chatRes.transmissions).toBeLessThan(nodes.length);

    const sosRes = simulateBroadcast({
      nodes,
      originIdx: 0,
      ch: 'sos',
      frameId: 'sim100_sos_1',
      seed: 20262,
      nowStartMs: 25_000,
    });
    expect(sosRes.reachedTarget).toBe(true);
    expect(sosRes.reached).toBeGreaterThanOrEqual(2);
  });

  it('simulates 1,000+ autonomous phones across 100 groups: verifies slot limits, de-dup LRU, rate caps, and 6-hop SOS', () => {
    const nodes = buildCrowdTopology({
      nodeCount: 1_024,
      groupCount: 100,
      width: 360,
      height: 180,
      radioRange: 55,
      maxOwnLinks: 4,
      maxForeignLinks: 3,
      seed: 11202,
    });

    for (const n of nodes) {
      expect(n.foreignLinks).toBeLessThanOrEqual(3);
      expect(n.ownLinks).toBeLessThanOrEqual(4);
      expect(n.seen.size).toBeLessThanOrEqual(8_000);
    }

    for (let i = 0; i < nodes.length; i++) {
      nodes[i]!.batteryPct = i % 7 === 0 ? 22 : 80;
    }

    const chatRes = simulateBroadcast({
      nodes,
      originIdx: 0,
      ch: 'chat',
      frameId: 'sim1000_chat_1',
      seed: 30261,
    });
    expect(chatRes.reachedTarget).toBe(true);
    expect(chatRes.transmissions).toBeLessThan(nodes.length * 0.75);

    const probeNode = nodes[500]!;
    let acceptedForeign = 0;
    for (let i = 0; i < 40; i++) {
      if (probeNode.budget.allow('chat', 7000 + i, 512, 50_000 + i)) acceptedForeign++;
    }
    expect(acceptedForeign).toBeLessThanOrEqual(12);
    expect(probeNode.budget.trackedOriginsCount).toBeLessThanOrEqual(1000);

    const sosRes = simulateBroadcast({
      nodes,
      originIdx: 0,
      ch: 'sos',
      frameId: 'sim1000_sos_1',
      seed: 30262,
      nowStartMs: 50_100,
    });
    expect(sosRes.reachedTarget).toBe(true);
    for (const n of nodes) {
      expect(n.seen.size).toBeLessThanOrEqual(8_000);
    }
  });
});
