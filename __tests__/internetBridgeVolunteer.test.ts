/**
 * B3.2 enforcement in the internet bridge. Personal traffic (this phone's own frames) never asks the ledger. Every
 * volunteer path asks before acting and records after:
 * - gateway uploads of other phones' own-group frames (offer(..., 'own', { relayed: true })) and foreign frames;
 * - foreign-tag polling (downloads for other groups);
 * - own-group downlink re-broadcast over the radio (no data: the radio gate; refused = delivered locally with TTL 0).
 * No gate injected = fail closed.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { InternetBridge, routingTagFor, utcDayIndex, type VolunteerGate } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const KEY_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';
const OWN_RT = routingTagFor(KEY_A, utcDayIndex(NOW));
const FOREIGN_RT = routingTagFor(KEY_B, utcDayIndex(NOW));

let seq = 0;
function frame(o: number, ch: MeshChannel = 'chat', rt = OWN_RT): WireFrame {
  seq += 1;
  const id = `f${String(seq).padStart(15, '0')}`;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: NOW, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(id, o, ch, env), rt };
}

class Gate implements VolunteerGate {
  allowed = true;
  downlink = true;
  asks: Array<[number, string, boolean, string | undefined]> = [];
  records: Array<[number, string, boolean, string | undefined]> = [];
  allow(bytes: number, direction: 'up' | 'down', sos: boolean, peer?: string) {
    this.asks.push([bytes, direction, sos, peer]);
    return this.allowed;
  }
  record(bytes: number, direction: 'up' | 'down', sos: boolean, peer?: string) {
    this.records.push([bytes, direction, sos, peer]);
  }
  relayDownlink() {
    return this.downlink;
  }
}

function mk(gate?: VolunteerGate, pollFrames: string[] = []) {
  const calls: { url: string; body?: string }[] = [];
  const injected: WireFrame[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body as string | undefined });
    if (init?.method === 'POST') {
      const n = JSON.parse(String(init.body)).frames.length;
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: n, duplicates: 0, rejected: 0 }) } as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: pollFrames.map((f, i) => ({ seq: i + 1, f })), cursor: pollFrames.length, more: false }) } as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: (f) => void injected.push(f), now: () => NOW, volunteer: gate });
  b.setNetwork(true, 'wifi');
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  return { b, calls, injected };
}

describe('B3.2: personal traffic never asks the ledger', () => {
  it('own frames upload with no gate at all, and the gate is never consulted', async () => {
    const g = new Gate();
    g.allowed = false;
    const { b, calls } = mk(g);
    expect(b.offer(frame(1), 'own')).toBe(true);
    await b.flush();
    expect(calls.some((c) => c.url.endsWith('/v1/frames'))).toBe(true);
    expect(g.asks).toEqual([]);
    expect(g.records).toEqual([]);
    const none = mk();
    expect(none.b.offer(frame(1), 'own')).toBe(true);
  });
});

describe('B3.2: gateway uploads for other phones', () => {
  it('no gate injected: relayed own-group and foreign frames are refused (fail closed)', () => {
    const { b } = mk();
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(9, 'chat', FOREIGN_RT), 'foreign')).toBe(false);
  });

  it('asks canForward before queueing a relayed own-group frame and records the bytes after the upload', async () => {
    const g = new Gate();
    const { b } = mk(g);
    const f = frame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    expect(g.asks[0]).toEqual([new TextEncoder().encode(encodeFrame(f)).length, 'up', false, '7']);
    await b.flush();
    expect(g.records).toEqual([[new TextEncoder().encode(encodeFrame(f)).length, 'up', false, '7']]);
  });

  it('another phone\'s SOS is volunteer_sos; a refused frame is never queued', async () => {
    const g = new Gate();
    const { b } = mk(g);
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer(frame(8, 'sos', FOREIGN_RT), 'foreign')).toBe(true);
    expect(g.asks[0]![2]).toBe(true);
    g.allowed = false;
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(false);
  });

  it('consent withdrawn or Stop All after queueing: volunteer items are dropped at flush; own frames still go', async () => {
    const g = new Gate();
    const { b, calls } = mk(g);
    const own = frame(1);
    const relayed = frame(7);
    b.offer(relayed, 'own', { relayed: true });
    b.offer(own, 'own');
    g.allowed = false;
    await b.flush();
    const posted = calls.filter((c) => c.body).map((c) => JSON.parse(c.body!).frames.map((x: { f: string }) => JSON.parse(x.f).id)).flat();
    expect(posted).toEqual([own.id]);
    expect(g.records).toEqual([]);
  });
});

describe('B3.2: downloads for others', () => {
  it('a foreign tag is polled only when the ledger allows it, and the downloaded bytes are recorded', async () => {
    const g = new Gate();
    const foreign = encodeFrame(frame(9, 'chat', FOREIGN_RT));
    const { b, calls } = mk(g, [foreign]);
    b.setSettings({ communityRelayEnabled: true });
    g.allowed = false;
    await b.poll(FOREIGN_RT, false);
    expect(calls).toEqual([]);
    expect(g.asks.at(-1)).toEqual([0, 'down', false, undefined]);
    g.allowed = true;
    await b.poll(FOREIGN_RT, false);
    expect(calls).toHaveLength(1);
    expect(g.records).toHaveLength(1);
    expect(g.records[0]![1]).toBe('down');
    expect(g.records[0]![0]).toBeGreaterThanOrEqual(new TextEncoder().encode(foreign).length);
  });

  it('own-tag polling is personal (no ask), but without the radio gate the downloaded frames are not re-broadcast (TTL 0)', async () => {
    const g = new Gate();
    g.downlink = false;
    const own = encodeFrame(frame(5, 'chat', OWN_RT));
    const { b, injected } = mk(g, [own]);
    await b.poll(OWN_RT, true);
    expect(g.asks).toEqual([]);
    expect(injected).toHaveLength(1);
    expect(injected[0]!.ttl).toBe(0);
    g.downlink = true;
    const again = mk(g, [encodeFrame(frame(6, 'chat', OWN_RT))]);
    await again.b.poll(OWN_RT, true);
    expect(again.injected[0]!.ttl).toBeGreaterThan(0);
  });
});

describe('B3.2: personal traffic has priority', () => {
  it('a batch carries own frames before frames relayed for others (SOS still first)', async () => {
    const g = new Gate();
    const { b, calls } = mk(g);
    const relayed = [frame(7), frame(8), frame(9)];
    for (const f of relayed) b.offer(f, 'own', { relayed: true });
    const own = frame(1);
    b.offer(own, 'own');
    const otherSos = frame(5, 'sos');
    b.offer(otherSos, 'own', { relayed: true });
    await b.flush();
    const ids = calls.filter((c) => c.body).map((c) => JSON.parse(c.body!).frames.map((x: { f: string }) => JSON.parse(x.f).id)).flat();
    expect(ids[0]).toBe(otherSos.id);
    expect(ids[1]).toBe(own.id);
  });
});
