/**
 * v11.2.0 Gemini review items — real (unmocked) logic: pocket attenuation offset and DTN priority.
 */
import { clampPocketOffsetDb, rssiToMeters, EkfRadarEngine } from '../src/engines/kalmanRadar';
import { DtnRelayCache, dtnPriority } from '../src/mesh/DtnRelayCache';
import { dueItems, type MeshChannel, type OutboxItem, type WireFrame } from '../src/mesh/MeshProtocol';

const frame = (id: string, ch: MeshChannel): WireFrame => ({ v: 1 as WireFrame['v'], id, o: 1, ttl: 3, ch, env: {} });

describe('pocket attenuation offset', () => {
  it('clamps to 0 (off) or 6..9 dB', () => {
    expect(clampPocketOffsetDb(0)).toBe(0);
    expect(clampPocketOffsetDb(-3)).toBe(0);
    expect(clampPocketOffsetDb(NaN)).toBe(0);
    expect(clampPocketOffsetDb(2)).toBe(6);
    expect(clampPocketOffsetDb(7.5)).toBe(7.5);
    expect(clampPocketOffsetDb(20)).toBe(9);
  });

  it('shortens the estimated distance when on, unchanged when off', () => {
    const off = rssiToMeters(-80, -59, 2.8, 0);
    const on = rssiToMeters(-80, -59, 2.8, 7.5);
    expect(on).toBeLessThan(off);
    expect(rssiToMeters(-80, -59, 2.8)).toBe(off);
    // 7.5 dB at n=2.8 ≈ factor 10^(7.5/28) ≈ 1.85
    expect(off / on).toBeGreaterThan(1.7);
    expect(off / on).toBeLessThan(2.0);
  });

  it('is applied by the EKF engine', () => {
    const base = { memberId: 2, peerId: 'p', displayName: 'A', role: 'member' as const, rawRssi: -82, localPressureDeltaHpa: 0, peerPressureDeltaHpa: 0, batteryPct: 80, isSos: false, isStillnessAlert: false, lastGateId: 0, hopCount: 0, nowMs: 1000 };
    const a = new EkfRadarEngine();
    const b = new EkfRadarEngine();
    b.setPocketOffsetDb(8);
    expect(b.getPocketOffsetDb()).toBe(8);
    const da = a.updatePeerMeasurement(undefined, base).distanceMeters;
    const db = b.updatePeerMeasurement(undefined, base).distanceMeters;
    expect(db).toBeLessThan(da);
  });
});

describe('DTN priority sos > location > text > voice', () => {
  it('ranks channels', () => {
    expect(dtnPriority('sos')).toBeLessThan(dtnPriority('anchor'));
    expect(dtnPriority('anchor')).toBeLessThan(dtnPriority('chat'));
    expect(dtnPriority('chat')).toBeLessThan(dtnPriority('voice'));
    expect(dtnPriority('beacon_relay')).toBe(dtnPriority('anchor'));
  });

  it('relay cache flushes in priority order, oldest first within a priority', () => {
    const c = new DtnRelayCache(10, 60_000, 15_000);
    c.add(frame('v1', 'voice'), false, 1);
    c.add(frame('t1', 'chat'), false, 2);
    c.add(frame('l1', 'anchor'), false, 3);
    c.add(frame('s1', 'sos'), false, 4);
    c.add(frame('t0', 'chat'), false, 5);
    expect(c.due(10).map((x) => x.frame.id)).toEqual(['s1', 'l1', 't1', 't0', 'v1']);
  });

  it('evicts voice before text before location, never SOS', () => {
    const c = new DtnRelayCache(3, 60_000, 15_000);
    c.add(frame('s', 'sos'), false, 1);
    c.add(frame('t', 'chat'), false, 2);
    c.add(frame('v', 'voice'), false, 3);
    expect(c.add(frame('l', 'anchor'), false, 4)).toBe(true);
    expect(c.due(10).map((x) => x.frame.id).sort()).toEqual(['l', 's', 't']);
    c.add(frame('l2', 'anchor'), false, 5);
    expect(c.due(10).map((x) => x.frame.id)).toEqual(['s', 'l', 'l2']);
  });

  it('outbox due items are ordered by priority, stable within a priority', () => {
    const item = (msgId: string, ch: MeshChannel): OutboxItem => ({ msgId, ch, body: '{}', createdMs: 0, expiresMs: 0, attempts: 0, lastSentMs: 0, lastLinks: 0, recipients: [2], ackedBy: [], openRecipients: false } as OutboxItem);
    const out = dueItems([item('v', 'voice'), item('a', 'chat'), item('s', 'sos'), item('b', 'chat'), item('r', 'rollcall')], 1000);
    expect(out.map((i) => i.msgId)).toEqual(['s', 'r', 'a', 'b', 'v']);
  });
});
