/**
 * B3.4 review finding (InternetBridge.ts:189): the B3.3 starvation fix gave every request a fixed total deadline (own
 * polls and uploads 30 s, foreign pages 15 s). React Native's fetch resolves only when the whole body has arrived, so a
 * request that is slow but progressing was killed and retried unchanged (same cursor, same batch) and could never
 * succeed: congested cellular in Mina or Arafat at 64-100 kbps.
 *
 * Now the deadline scales with the bytes the request can move (at a 64 kbps floor), and after a timeout the next own
 * page, foreign page or upload batch is smaller, so a slower link still converges. A request that never answers is
 * still abandoned (foreignPollStarvationB34).
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';
import { bridgeVolunteerGate, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const OWN_RT = routingTagFor(KEY_A, utcDayIndex(NOW));
const RT1 = routingTagFor('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=', utcDayIndex(NOW));
let seq = 0;

/** A frame whose encoded size is close to `bytes` (the bridge's per-frame limit is 32 KB). */
function frame(o: number, bytes: number, rt = OWN_RT, ch: MeshChannel = 'voice'): WireFrame {
  seq += 1;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: NOW, payloadB64: 'A'.repeat(Math.max(32, bytes - 400)), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(`s${String(seq).padStart(15, '0')}`, o, ch, env), rt };
}

/**
 * A link that moves `bytesPerSec` (request plus response bytes) and honours the abort signal like React Native's
 * fetch: the promise settles only when every byte has arrived.
 */
function slowLink(bytesPerSec: number, pages: Map<string, WireFrame[]>) {
  const gets: Array<{ rt: string; limit: number; aborted: boolean; done: boolean }> = [];
  const posts: Array<{ ids: string[]; aborted: boolean; done: boolean }> = [];
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
  const fetchFn = ((url: string, init?: RequestInit) => {
    let body: unknown;
    let bytes: number;
    let rec: { aborted: boolean; done: boolean };
    if (init?.method === 'POST') {
      const frames = JSON.parse(String(init.body)).frames as Array<{ f: string }>;
      const p = { ids: frames.map((x) => JSON.parse(x.f).id as string), aborted: false, done: false };
      posts.push(p);
      rec = p;
      body = { ok: true, accepted: frames.length, duplicates: 0, rejected: 0 };
      bytes = String(init.body).length + 100;
    } else {
      const u = new URL(url);
      const rt = u.searchParams.get('rt') ?? '';
      const limit = Number(u.searchParams.get('limit'));
      const after = Number(u.searchParams.get('after') ?? 0);
      const g = { rt, limit, aborted: false, done: false };
      gets.push(g);
      rec = g;
      const all = pages.get(rt) ?? [];
      const slice = all.slice(after, after + limit);
      body = { ok: true, frames: slice.map((f, i) => ({ seq: after + i + 1, f: encodeFrame(f) })), cursor: after + slice.length, more: after + slice.length < all.length };
      bytes = JSON.stringify(body).length + 300;
    }
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => {
        rec.done = true;
        resolve(ok(body));
      }, Math.ceil((bytes / bytesPerSec) * 1000) + 500);
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        rec.aborted = true;
        reject(new Error('aborted'));
      });
    });
  }) as unknown as typeof fetch;
  return { fetchFn, gets, posts };
}

let t = NOW;
function bridge(fetchFn: typeof fetch, injected: WireFrame[], net: 'wifi' | 'cellular' = 'wifi') {
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787',
    appKey: 'k',
    installId: '1'.repeat(32),
    fetchFn,
    inject: (f) => void injected.push(f),
    now: () => t,
    volunteer: bridgeVolunteerGate(() => true),
  });
  b.setNetwork(true, net);
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  return b;
}

/** Runs `p` while advancing the fake clock (and the bridge's own clock) in steps. */
async function runFor<T>(p: Promise<T>, ms: number, step = 1_000): Promise<T> {
  let done = false;
  void p.finally(() => (done = true));
  for (let waited = 0; waited < ms && !done; waited += step) {
    t += step;
    await jest.advanceTimersByTimeAsync(step);
  }
  return p;
}

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  t = NOW;
  resetVolunteerLedgerForTests();
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

const KBPS_64 = 8_000; // bytes per second
const KBPS_32 = 4_000;

describe('slow but progressing requests complete', () => {
  it('own poll: a 50-frame page of about 400 KB at 64 kbps (about 50 s) arrives and the cursor moves on', async () => {
    const page = Array.from({ length: 50 }, (_, i) => frame(100 + i, i % 4 === 0 ? 30_000 : 1_500));
    const link = slowLink(KBPS_64, new Map([[OWN_RT, page]]));
    const injected: WireFrame[] = [];
    const b = bridge(link.fetchFn, injected);
    await runFor(b.poll(OWN_RT, true), 300_000);
    expect(link.gets[0]!.aborted).toBe(false);
    expect(injected.map((f) => f.id)).toEqual(page.map((f) => f.id));
  });

  it('upload: a 20-frame batch of photo / voice frames (about 640 KB) at 64 kbps is uploaded', async () => {
    const link = slowLink(KBPS_64, new Map());
    const b = bridge(link.fetchFn, []);
    const frames = Array.from({ length: 20 }, (_, i) => frame(7, 32_000 - 100 - i));
    for (const f of frames) expect(b.offer(f, 'own')).toBe(true);
    await runFor(b.flush(), 300_000);
    expect(link.posts[0]!.done).toBe(true);
    expect(link.posts[0]!.ids).toHaveLength(20);
  });

  it('foreign page: 7 frames (about 230 KB) at 64 kbps (about 29 s) are brought down', async () => {
    const page = Array.from({ length: 7 }, (_, i) => frame(300 + i, 32_000 - 100, RT1, 'chat'));
    const link = slowLink(KBPS_64, new Map([[RT1, page]]));
    const injected: WireFrame[] = [];
    const b = bridge(link.fetchFn, injected);
    b.setSettings({ communityRelayEnabled: true });
    await runFor(b.poll(RT1, false), 300_000);
    expect(link.gets[0]!.aborted).toBe(false);
    expect(injected.map((f) => f.id)).toEqual(page.map((f) => f.id));
  });
});

describe('a slower link still converges: after a timeout the next request is smaller', () => {
  it('upload at 32 kbps: every frame is uploaded after the batch shrinks', async () => {
    const link = slowLink(KBPS_32, new Map());
    const b = bridge(link.fetchFn, []);
    const frames = Array.from({ length: 20 }, (_, i) => frame(9, 32_000 - 100 - i));
    for (const f of frames) b.offer(f, 'own');
    const uploadedIds = () => new Set(link.posts.filter((p) => p.done).flatMap((p) => p.ids));
    // Flushed every 10 s, as the bridge's tick does, for up to an hour.
    for (let s = 0; s < 3_600 && uploadedIds().size < 20; s++) {
      if (s % 10 === 0) void b.flush();
      t += 1_000;
      await jest.advanceTimersByTimeAsync(1_000);
    }
    const uploaded = uploadedIds();
    expect(uploaded.size).toBe(20);
    expect(link.posts.some((p) => p.aborted)).toBe(true);
  });

  it('own poll: after a page timed out, the next page asks for fewer frames', async () => {
    const page = Array.from({ length: 50 }, (_, i) => frame(500 + i, 31_000));
    const link = slowLink(1_000, new Map([[OWN_RT, page]])); // about 8 kbps: a full page cannot arrive in time
    const b = bridge(link.fetchFn, []);
    await runFor(b.poll(OWN_RT, true), 900_000);
    expect(link.gets[0]!.aborted).toBe(true);
    t += 400_000;
    void b.poll(OWN_RT, true);
    await jest.advanceTimersByTimeAsync(1);
    expect(link.gets[1]!.limit).toBeLessThan(link.gets[0]!.limit);
  });
});
