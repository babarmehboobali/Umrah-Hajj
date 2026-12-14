/**
 * 1.4.0 Smart Courier engine: wire validation, TTL caps, relay limits, DTN cache admission/eviction rules.
 * Ported to Jest from ChatGPT's dependency-free scripts/verify-courier.cjs (20 checks), with real module imports.
 */
import * as F from '@/mesh/FriendCarry';
import * as M from '@/mesh/MeshProtocol';
import * as R from '@/mesh/RelayPolicy';
import { DtnRelayCache as C } from '@/mesh/DtnRelayCache';

const now = Date.UTC(2026, 10, 27);
const b64 = (n: number) => Buffer.alloc(n, 1).toString('base64');
const sealed = { v: 2, n: b64(12), c: b64(48), m: b64(16) };
const common: any = { pub: 1, from: 'alice', to: 'bob', id: 'message-1', fm: 1000, tm: 1001, cs: sealed };
const dm: any = { ...common, fdm: 1, ts: now, r: { v: 3, dh: b64(32), nonce: b64(12), ct: b64(64), n: 1, pn: 0 } };
const rc: any = { ...common, fdr: 1, s: sealed };
const ok = (x: unknown) => F.isFriendCarryBody(x, now);
const frame = (i: number, ch: any = 'friend_carry', ts = now): any =>
  M.makeFrame(i.toString(16).padStart(32, '0'), 1000, ch, { timestampMs: ts, ciphertextBase64: b64(128) } as any);

describe('Smart Courier protocol', () => {
  test('valid sealed ratchet message and receipt', () => { expect(ok(dm)).toBe(true); expect(ok(rc)).toBe(true); });
  test('rejects plaintext, requests, group payloads and extra fields', () => {
    for (const b of [{ ...dm, text: 'secret' }, { ...dm, fr: 1 }, { ...dm, room: 'a' }, { ...dm, r: { ...dm.r, text: 'secret' } }]) expect(ok(b)).toBe(false);
  });
  test('bounds the optional authenticated ratchet-introduction generation', () => {
    const withHeader = (x: object) => ({ ...dm, r: { ...dm.r, x: { ek: b64(32), sid: 1, ...x } } });
    for (const x of [{}, { g: 1 }, { g: 0x7fffffff }]) expect(ok(withHeader(x))).toBe(true);
    for (const x of [{ g: 0 }, { g: -1 }, { g: 1.25 }, { g: '1' }, { g: 0x80000000 }, { extra: 1 }]) {
      expect(ok(withHeader(x))).toBe(false);
    }
  });
  test('rejects an absent capability and a legacy DM', () => {
    expect(ok({ ...dm, cs: undefined })).toBe(false);
    expect(ok({ ...common, fdm: 1, s: sealed, ts: now })).toBe(false);
  });
  test('rejects malformed crypto fields and excessive counters', () => {
    for (const r of [{ ...dm.r, ct: 'bad!' }, { ...dm.r, ct: b64(15000) }, { ...dm.r, n: -1 }, { ...dm.r, pn: 1e10 }]) expect(ok({ ...dm, r })).toBe(false);
  });
  test('rejects a reset receipt, invalid recipient and excessive clock skew', () => {
    for (const b of [{ ...rc, rs: 1 }, { ...dm, to: 'alice' }, { ...dm, ts: now + 11 * 60000 }, { ...dm, ts: now - 74 * 3600000 }]) expect(ok(b)).toBe(false);
  });
  test('wire freshness boundaries', () => {
    expect(F.isFriendCarryFresh(now - 1199999, now)).toBe(true);
    expect(F.isFriendCarryFresh(now - 1200000, now)).toBe(false);
    expect(F.isFriendCarryFresh(now + 120001, now)).toBe(false);
  });
  test('classic route every third retry and for an unsupported peer', () => {
    expect([1, 2, 3, 4, 5, 6].map((i) => F.preferFriendCarry(true, i))).toEqual([true, true, false, true, true, false]);
    expect(F.preferFriendCarry(false, 1)).toBe(false);
  });
  test('wire parsing and channel-specific TTL caps', () => {
    const f = frame(1);
    expect(f.ttl).toBe(6); expect(f.t0).toBe(6);
    expect(M.parseFrame({ ...f, ttl: 99 } as any)!.ttl).toBe(6);
    expect(M.makeFrame(f.id, 1000, 'chat', f.env, 99).ttl).toBe(4);
    expect(M.parseFrame(M.encodeFrame(f))!.ch).toBe('friend_carry');
  });
  test('community relay and battery limits', () => {
    // B3.4 DF-6 (owner decision 1): 40 % is a hard floor, also while charging (was: 30 %, and any level while charging).
    const c = { communityRelayEnabled: true, batteryPct: 40 } as any;
    expect(R.shouldRelayForeignChannel('friend_carry', c)).toBe(true);
    expect(R.shouldRelayForeignChannel('friend_carry', { ...c, batteryPct: 39 })).toBe(false);
    expect(R.shouldRelayForeignChannel('friend_carry', { ...c, communityRelayEnabled: false })).toBe(false);
    expect(R.shouldRelayForeignChannel('friend_carry', { ...c, batteryPct: 5, charging: true })).toBe(false);
  });
  test('courier ranks below SOS', () => { expect(M.dtnPriority('sos')).toBeLessThan(M.dtnPriority('friend_carry')); });
});

describe('Smart Courier cache', () => {
  test('requires a foreign frame and original freshness', () => {
    const c = new C();
    expect(c.add(frame(1), false, now)).toBe(false);
    expect(c.add(frame(2, 'friend_carry', now - 1200000), true, now)).toBe(false);
    expect(c.add(frame(3), true, now)).toBe(true);
  });
  test('no immediate return to ingress; a handoff consumes one copy', () => {
    const c = new C(); const f = frame(1);
    expect(c.add(f, true, now, { ingressPeer: 'a' })).toBeTruthy();
    expect(c.due(now, 12, 'a').length).toBe(0);
    expect(c.due(now, 12, 'b').length).toBe(1);
    const before = c.copiesLeft(f.id)!;
    c.markFlushed(f.id, now, 'b');
    expect(c.copiesLeft(f.id)).toBe(before - 1);
    expect(c.due(now, 12, 'b').length).toBe(0);
  });
  test('a duplicate courier cannot renew a cache entry', () => {
    const c = new C(); const f = frame(1);
    expect(c.add({ ...f, ttl: 2 }, true, now)).toBeTruthy();
    expect(c.add(f, true, now + 1000)).toBe(false);
    expect(c.due(now + 1000)[0]!.frame.ttl).toBe(2);
  });
  test('a snapshot restore keeps eligible courier frames', () => {
    const c = new C(); const d = new C();
    expect(c.add(frame(1), true, now)).toBeTruthy();
    d.restore(JSON.parse(JSON.stringify(c.serialize('g', now))), 'g', now + 30000);
    expect(d.courierCount(now + 30000)).toBe(1);
  });
  test('mailbox mode cannot prolong the courier expiry', () => {
    const c = new C(); c.setMailboxMode(true);
    expect(c.add(frame(1), true, now)).toBeTruthy();
    expect(c.courierCount(now + 1200000)).toBe(0);
  });
  test('a courier frame cannot evict our own SOS or overwrite our own nonce', () => {
    const c = new C(1);
    expect(c.add(frame(1, 'sos'), false, now)).toBeTruthy();
    expect(c.add(frame(2), true, now)).toBe(false);
    expect(c.add(frame(1), true, now)).toBe(false);
    expect(c.due(now)[0]!.frame.ch).toBe('sos');
  });
  test('turning the courier off purges carried frames but keeps our own traffic', () => {
    const c = new C(); c.add(frame(1, 'sos'), false, now); c.add(frame(2), true, now);
    c.clearCourier();
    expect(c.size).toBe(1); expect(c.courierCount(now)).toBe(0);
  });
  test('10,000 attempted admissions stay bounded (8 frames, under 512 KB)', () => {
    const c = new C();
    for (let i = 0; i < 10000; i++) c.add(frame(i), true, now);
    expect(c.size).toBe(8); expect(c.bytes).toBeLessThan(512 * 1024);
  });
  test('six forwarding steps along a disconnected chain, then the hop budget is spent', () => {
    let f = frame(1);
    for (let hop = 0; hop < 6; hop++) {
      expect(f.ttl).toBeGreaterThan(0);
      const c = new C(); const d = new C();
      expect(c.add({ ...f, ttl: f.ttl - 1 }, true, now + hop * 1000, { ingressPeer: 'prev' })).toBeTruthy();
      d.restore(c.serialize('g', now + hop * 1000), 'g', now + hop * 1000 + 500);
      const next = d.due(now + hop * 1000 + 500, 1, 'next');
      expect(next.length).toBe(1);
      f = next[0]!.frame;
    }
    expect(f.ttl).toBe(0);
  });
});
