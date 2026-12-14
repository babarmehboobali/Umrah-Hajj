/** 11.5.0 / 1.1.0 — review round 2 (C01/C04/H01/H05/H07) + range features (spray-and-wait DTN, persistence, gateway election, peer scoring). */
import { webcrypto } from 'crypto';
if (!(globalThis as any).crypto?.getRandomValues) (globalThis as any).crypto = webcrypto;
import {
  checkWireBinding,
  envelopeFingerprint,
  ForeignSeenCache,
  makeFrame,
  parseFrame,
  wireBindingFor,
  type MeshChannel,
  type WireFrame,
} from '../src/mesh/MeshProtocol';
import {
  admitPendingRelay,
  adaptRelayPlan,
  OWN_SOS_RELAYS_PER_WINDOW,
  PeerScoreTable,
  PENDING_RELAY_MAX,
  PENDING_RELAY_SOS_RESERVED,
  RelayBudget,
} from '../src/mesh/RelayPolicy';
import { DtnRelayCache, MAX_DTN_FRAMES, SPRAY_COPIES_OWN, sprayCopiesFor } from '../src/mesh/DtnRelayCache';
import { DtnPersistence, DTN_STORE_KEY, openSnapshot, sealSnapshot, type KvStore } from '../src/mesh/DtnPersistence';
import { GatewayElection } from '../src/mesh/GatewayElection';
import { createLiveRouter } from '../src/mesh/liveRoutes';

let n = 0;
const fid = () => `frame${(++n).toString(16).padStart(12, '0')}`;
const env = (sig = 'ab'.repeat(32), ct = 'Y3Q=') => ({ nonceHex: 'a'.repeat(24), senderId: 9, timestampMs: 1, ciphertextBase64: ct, signatureHex: sig });
const fr = (ch: MeshChannel = 'chat', o = 9): WireFrame => makeFrame(fid(), o, ch, env());

describe('C01 wire binding', () => {
  it('ok / legacy / bad', () => {
    const f = makeFrame(fid(), 9, 'chat', {});
    expect(checkWireBinding(f, { _wb: wireBindingFor('chat') })).toBe('ok');
    expect(checkWireBinding(f, { text: 'x' })).toBe('legacy');
    expect(checkWireBinding({ ...f, ch: 'sos' }, { _wb: wireBindingFor('chat') })).toBe('bad');
    expect(checkWireBinding({ ...f, ttl: 6, t0: 6 }, { _wb: wireBindingFor('chat') })).toBe('bad');
    expect(checkWireBinding(f, { _wb: 'garbage' })).toBe('bad');
    expect(checkWireBinding(f, 'str')).toBe('bad');
    const s = makeFrame(fid(), 9, 'sos', {});
    expect(checkWireBinding({ ...s, ttl: 3 }, { _wb: wireBindingFor('sos') })).toBe('ok'); // relays may lower ttl
  });
  it('fingerprint differs for a tampered ciphertext with the same signature', () => {
    expect(envelopeFingerprint(env('ab'.repeat(32), 'AAAA'))).not.toBe(envelopeFingerprint(env('ab'.repeat(32), 'AAAB')));
    const c = new ForeignSeenCache(10);
    c.add('x', envelopeFingerprint(env()), 1);
    expect(c.hasSame('x', envelopeFingerprint(env()), 2)).toBe(true);
    expect(c.hasSame('x', envelopeFingerprint(env('cd'.repeat(32))), 2)).toBe(false);
  });
});

describe('H07 per-channel TTL cap', () => {
  it('beacon_relay cannot inherit the chat hop budget, chat cannot inherit SOS', () => {
    expect(parseFrame({ v: 2, id: fid(), o: 9, ttl: 4, ch: 'beacon_relay', env: {} })!.ttl).toBe(2);
    expect(parseFrame({ v: 2, id: fid(), o: 9, ttl: 6, ch: 'chat', env: {} })!.ttl).toBe(4);
    expect(parseFrame({ v: 2, id: fid(), o: 9, ttl: 6, ch: 'sos', env: {} })!.ttl).toBe(6);
    expect(parseFrame({ v: 2, id: fid(), o: 9, ttl: 3, ch: 'media_hd', env: {} })!.ttl).toBe(1);
  });
});

describe('C04 own-group SOS limits', () => {
  it('RelayBudget: SOS has its own hard ceiling', () => {
    const b = new RelayBudget(40, 10_000);
    let ok = 0;
    for (let i = 0; i < 100; i++) if (b.allow('sos', 1000)) ok++;
    expect(ok).toBe(OWN_SOS_RELAYS_PER_WINDOW);
    expect(b.allow('chat', 1000)).toBe(true); // SOS never starves chat accounting
    expect(b.allow('sos', 12_000)).toBe(true); // window slides
  });
  it('pending queue: 300 hard max, 60 reserved for SOS', () => {
    expect(admitPendingRelay(239, 0, false)).toBe('ok');
    expect(admitPendingRelay(PENDING_RELAY_MAX - PENDING_RELAY_SOS_RESERVED, 0, false)).toBe('reject');
    expect(admitPendingRelay(240, 0, true)).toBe('ok');
    expect(admitPendingRelay(300, 60, true)).toBe('evict_non_sos');
    expect(admitPendingRelay(300, 300, true)).toBe('reject');
    // simulate a flood of SOS + chat: total never exceeds 300
    let total = 0, sos = 0;
    for (let i = 0; i < 2000; i++) {
      const isSos = i % 2 === 0;
      const a = admitPendingRelay(total, sos, isSos);
      if (a === 'ok') { total++; if (isSos) sos++; }
      if (a === 'evict_non_sos') sos++;
      expect(total).toBeLessThanOrEqual(PENDING_RELAY_MAX);
    }
  });
});

describe('H05 + spray-and-wait DTN', () => {
  it('foreign frames never evict own frames', () => {
    const c = new DtnRelayCache();
    for (let i = 0; i < MAX_DTN_FRAMES; i++) expect(c.add(fr('chat'), false, 1000)).toBe(true);
    expect(c.add(fr('sos'), true, 1001)).toBe(false);
    expect(c.size).toBe(MAX_DTN_FRAMES);
    expect(c.foreignSize).toBe(0);
  });
  it('own frames evict foreign first, own SOS is never evicted', () => {
    const c = new DtnRelayCache(10);
    for (let i = 0; i < 5; i++) c.add(fr('chat'), true, 1000 + i);
    for (let i = 0; i < 5; i++) c.add(fr('sos'), false, 2000 + i);
    for (let i = 0; i < 5; i++) expect(c.add(fr('chat'), false, 3000 + i)).toBe(true);
    expect(c.foreignSize).toBe(0);
    const c2 = new DtnRelayCache(3);
    for (let i = 0; i < 3; i++) c2.add(fr('sos'), false, 1);
    expect(c2.add(fr('chat'), false, 2)).toBe(false);
  });
  it('byte cap is enforced', () => {
    const c = new DtnRelayCache(60, 20 * 60_000, 15_000, 20, 2000);
    for (let i = 0; i < 30; i++) c.add({ ...fr('chat'), env: env('ab'.repeat(32), 'x'.repeat(400)) }, false, i + 1);
    expect(c.bytes).toBeLessThanOrEqual(2000);
  });
  it('copy budget is spent per distinct phone, then the frame only waits', () => {
    const c = new DtnRelayCache();
    const f = fr('chat');
    c.add(f, false, 1, { ingressPeer: 'src' });
    expect(c.due(2, 12, 'src')).toHaveLength(0);
    for (let i = 0; i < SPRAY_COPIES_OWN; i++) {
      expect(c.due(2, 12, `p${i}`).map((d) => d.frame.id)).toContain(f.id);
      c.markFlushed(f.id, 2, `p${i}`);
      expect(c.due(3, 12, `p${i}`)).toHaveLength(0);
    }
    expect(c.copiesLeft(f.id)).toBe(0);
    expect(c.due(100_000, 12, 'fresh')).toHaveLength(0);
    expect(c.size).toBe(1); // still kept for de-dup until expiry
    expect(sprayCopiesFor('sos', false)).toBeGreaterThan(sprayCopiesFor('chat', true));
  });
  it('serialize/restore keeps copies, sentTo and expiry; other group scope keeps foreign only', () => {
    const c = new DtnRelayCache();
    const own = fr('chat');
    const foreign = fr('sos');
    c.add(own, false, 1000, { ingressPeer: 'a' });
    c.add(foreign, true, 1000);
    c.markFlushed(own.id, 1100, 'b');
    const snap = JSON.parse(JSON.stringify(c.serialize('g1', 1200)));
    const r = new DtnRelayCache();
    expect(r.restore(snap, 'g1', 2000)).toBe(2);
    expect(r.copiesLeft(own.id)).toBe(SPRAY_COPIES_OWN - 1);
    expect(r.due(2000, 12, 'b')).toHaveLength(1); // only the foreign one: own already handed to b
    const other = new DtnRelayCache();
    expect(other.restore(snap, 'g2', 2000)).toBe(1);
    const expired = new DtnRelayCache();
    expect(expired.restore(snap, 'g1', 1000 + 21 * 60_000)).toBe(0);
    expect(new DtnRelayCache().restore({ v: 9 }, 'g1', 1)).toBe(0);
  });
});

describe('persistent encrypted DTN (restart)', () => {
  const mem = (): KvStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => { data.set(k, v); } };
  };
  it('survives a "process restart" and is unreadable without the key', async () => {
    const store = mem();
    const secrets = mem();
    const c = new DtnRelayCache();
    const f = fr('sos');
    const now = Date.now();
    c.add(f, false, now);
    const p1 = new DtnPersistence(store, secrets);
    expect(await p1.saveNow(c, 'grp', now)).toBe(true);
    expect(await p1.saveNow(c, 'grp', now)).toBe(false); // unchanged → no write
    const raw = store.data.get(DTN_STORE_KEY)!;
    expect(raw).not.toContain(f.id);
    expect(raw).not.toContain('sos');
    // new process: fresh objects, same storage
    const restored = new DtnRelayCache();
    const p2 = new DtnPersistence(store, secrets);
    expect(await p2.load(restored, 'grp', now + 1000)).toBe(1);
    expect(restored.due(now + 1000, 12, 'peer')[0]!.frame.id).toBe(f.id);
    // wrong key → nothing
    const wrong = new Uint8Array(32).fill(7);
    expect(openSnapshot(raw, wrong)).toBeNull();
    const tampered = raw.slice(0, -4) + 'AAAA';
    const key = new Uint8Array(Buffer.from(secrets.data.get('mesh_dtn_key_v1')!, 'base64'));
    expect(openSnapshot(tampered, key)).toBeNull();
    expect(openSnapshot(sealSnapshot(c.serialize('grp', now), key), key)).not.toBeNull();
  });
  it('does not restore into the live cache after startup loses ownership', async () => {
    const store = mem();
    const secrets = mem();
    const original = new DtnRelayCache();
    const now = Date.now();
    original.add(fr('sos'), false, now);
    const persistence = new DtnPersistence(store, secrets);
    expect(await persistence.saveNow(original, 'first', now)).toBe(true);

    const live = new DtnRelayCache();
    let current = true;
    const pending = persistence.load(live, 'first', now, () => current);
    current = false;
    expect(await pending).toBe(0);
    expect(live.due(now, 12, 'peer')).toEqual([]);
    expect(await persistence.load(live, 'first', now, () => true)).toBe(1);
  });
  it('storage failures never throw', async () => {
    const bad: KvStore = { getItem: async () => { throw new Error('io'); }, setItem: async () => { throw new Error('io'); } };
    const p = new DtnPersistence(bad, bad);
    expect(await p.load(new DtnRelayCache(), 'g')).toBe(0);
    const c = new DtnRelayCache();
    c.add(fr(), false, Date.now());
    expect(await p.saveNow(c, 'g')).toBe(false);
  });
});

describe('gateway election', () => {
  it('exactly one phone with internet uploads relayed frames; everyone agrees', () => {
    const now = 1_000_000;
    const ids = [11, 22, 33, 44];
    const views = ids.map((self) => {
      const g = new GatewayElection();
      for (const o of ids) if (o !== self) g.noteMember(o, true, now);
      return g.electedGateway(self, true, now);
    });
    expect(new Set(views).size).toBe(1);
    const uploaders = ids.filter((self) => {
      const g = new GatewayElection();
      for (const o of ids) if (o !== self) g.noteMember(o, true, now);
      return g.shouldUploadRelayed(self, true, false, now);
    });
    expect(uploaders).toHaveLength(1);
  });
  it('SOS is uploaded by every phone with internet, rate limited', () => {
    const g = new GatewayElection();
    g.noteMember(5, true, 0);
    let ok = 0;
    for (let i = 0; i < 200; i++) if (g.shouldUploadRelayed(6, true, true, 1000)) ok++;
    expect(ok).toBe(60);
    expect(g.shouldUploadRelayed(6, false, true, 1000)).toBe(false);
  });
  it('stale gateways drop out; the epoch rotates the winner', () => {
    const g = new GatewayElection();
    g.noteMember(5, true, 0);
    expect(g.electedGateway(6, true, 10 * 60_000)).toBe(6);
    const winners = new Set<number>();
    for (let e = 0; e < 20; e++) {
      const t = e * 10 * 60_000;
      const h = new GatewayElection();
      [1, 2, 3, 4].forEach((m) => h.noteMember(m, true, t));
      winners.add(h.electedGateway(9, true, t)!);
    }
    expect(winners.size).toBeGreaterThan(1);
  });
});

describe('adaptive multi-hop (peer scoring)', () => {
  it('scores signal, freshness and usefulness; bounded', () => {
    const t = new PeerScoreTable(50);
    t.noteRssi('near', -45, 0);
    t.noteRssi('far', -92, 0);
    for (let i = 0; i < 10; i++) t.noteFrame('useful', true, 0);
    for (let i = 0; i < 10; i++) t.noteFrame('echo', false, 0);
    expect(t.score('near', 0)).toBeGreaterThan(t.score('far', 0));
    expect(t.score('useful', 0)).toBeGreaterThan(t.score('echo', 0));
    expect(t.score('useful', 0)).toBeGreaterThan(t.score('useful', 10 * 60_000));
    expect(t.score('unknown', 0)).toBe(0.5);
    expect(t.ranked(['echo', 'useful'], 0)[0]).toBe('useful');
    for (let i = 0; i < 500; i++) t.noteFrame(`p${i}`, true, i);
    expect(t.size).toBe(50);
  });
  it('dense crowd: far copies relayed sooner/more, close copies later/less; SOS untouched', () => {
    const base = { probability: 0.4, minDelayMs: 20, maxDelayMs: 100, cancelAfterRelayCopies: 3 };
    expect(adaptRelayPlan(base, -45, false).probability).toBeLessThan(0.4);
    expect(adaptRelayPlan(base, -90, false).probability).toBeGreaterThan(0.4);
    expect(adaptRelayPlan(base, -90, false).maxDelayMs).toBeLessThan(100);
    expect(adaptRelayPlan(base, -45, true)).toBe(base);
    expect(adaptRelayPlan({ ...base, probability: 1 }, -45, false).probability).toBe(1);
  });
});

describe('H01 per-send route results', () => {
  it('concurrent sends never overwrite each other', async () => {
    const delays: Record<string, number> = { a: 30, b: 5 };
    const router = createLiveRouter({
      radioAvailable: () => true,
      internetUsable: () => true,
      broadcast: async (f) => { await new Promise((r) => setTimeout(r, delays[f.id.slice(-1)] ?? 1)); return f.id.endsWith('a') ? 3 : 0; },
      offerInternet: (f) => f.id.endsWith('b'),
    });
    const fa = makeFrame('x'.repeat(23) + 'a', 9, 'chat', {});
    const fb = makeFrame('x'.repeat(23) + 'b', 9, 'chat', {});
    const [ra, rb] = await Promise.all([router.route(fa, false), router.route(fb, false)]);
    expect(ra.meshLinks).toBe(3);
    expect(ra.routes).toEqual(['mesh']);
    expect(rb.meshLinks).toBe(0);
    expect(rb.routes).toEqual(['internet']);
    expect(router.inFlight).toBe(0);
  });
});
