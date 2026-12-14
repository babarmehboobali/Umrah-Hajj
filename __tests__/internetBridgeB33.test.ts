/**
 * B3.3 internet bridge, against the real ledger glue (bridgeVolunteerGate):
 * - item 1: an upload batch reserves the bytes of its volunteer frames first and trims what does not fit, so the 100 MB
 *   cap is hard; an upload that left the phone is counted even when it was not acknowledged; each page of a
 *   foreign-tag poll reserves its bound, and Stop All / a withdrawal stops a running poll (no further page, and the page
 *   in flight is not passed on).
 * - item 3: read receipts of other members of the user's own group (gateway uplink) are carried under the same
 *   consent and ledger rules; other groups' read frames stay refused.
 * - item 4: live location updates and their end (chat_ctrl) ride the bridge with the same gates.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { BRIDGE_CHANNELS, InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';
import {
  bridgeVolunteerGate,
  initVolunteerLedger,
  recordVolunteerData,
  resetVolunteerLedgerForTests,
  setVolunteerEnvironment,
  volunteerState,
} from '@/mesh/relayAccounting/volunteerLedger';
import { MB } from '@/mesh/relayAccounting/relayAccounting';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const KEY_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';
const OWN_RT = routingTagFor(KEY_A, utcDayIndex(NOW));
const FOREIGN_RT = routingTagFor(KEY_B, utcDayIndex(NOW));
let t = NOW;

let seq = 0;
function frame(o: number, ch: MeshChannel = 'chat', rt = OWN_RT): WireFrame {
  seq += 1;
  const id = `g${String(seq).padStart(15, '0')}`;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: NOW, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(id, o, ch, env), rt };
}
const bytesOf = (f: WireFrame) => new TextEncoder().encode(encodeFrame(f)).length;

type Reply = { status: number; body?: unknown };
function mk(opts: { post?: () => Reply; get?: (n: number) => Reply; onGet?: (n: number) => void } = {}) {
  const posts: string[][] = [];
  let gets = 0;
  const injected: WireFrame[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    t += 30_000; // a request takes a while: the ledger's fairness buckets refill meanwhile
    if (init?.method === 'POST') {
      const frames = JSON.parse(String(init.body)).frames as Array<{ f: string }>;
      posts.push(frames.map((x) => JSON.parse(x.f).id));
      const r = opts.post?.() ?? { status: 200, body: { ok: true, accepted: frames.length, duplicates: 0, rejected: 0 } };
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as Response;
    }
    gets += 1;
    opts.onGet?.(gets);
    const r = opts.get?.(gets) ?? { status: 200, body: { ok: true, frames: [], cursor: 0, more: false } };
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787',
    appKey: 'k',
    installId: '1'.repeat(32),
    fetchFn,
    inject: (f) => void injected.push(f),
    now: () => t,
    volunteer: bridgeVolunteerGate(() => true),
  });
  b.setNetwork(true, 'cellular');
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  b.setSettings({ communityRelayEnabled: true });
  return { b, posts, injected, gets: () => gets };
}

function memKv() {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
}

beforeEach(async () => {
  resetVolunteerLedgerForTests();
  t = NOW;
  const l = await initVolunteerLedger(memKv(), { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
});

describe('item 1: the metered allowance is a hard cap for upload batches', () => {
  it('near the cap, a batch carries only the volunteer frames that fit (own frames always go)', async () => {
    const { b, posts } = mk();
    const relayed = Array.from({ length: 10 }, (_, i) => frame(10 + i));
    const each = bytesOf(relayed[0]!);
    recordVolunteerData(100 * MB - 3 * each - 10, 'down', false, 'earlier');
    t += 3600_000;
    for (const f of relayed) expect(b.offer(f, 'own', { relayed: true })).toBe(true); // each fits on its own
    const own = frame(1);
    b.offer(own, 'own');
    await b.flush();
    const sent = posts.flat();
    expect(sent).toContain(own.id);
    expect(sent.filter((id) => id !== own.id)).toHaveLength(3);
    expect(volunteerState()!.meteredUsedBytes).toBeLessThanOrEqual(100 * MB);
  });

  it('an upload that left the phone is counted even when the Worker did not acknowledge it', async () => {
    const { b } = mk({ post: () => ({ status: 503 }) });
    const f = frame(7);
    b.offer(f, 'own', { relayed: true });
    await b.flush();
    expect(volunteerState()!.meteredUsedBytes).toBe(bytesOf(f));
  });

  it('a successful upload is counted once (not again on the acknowledgement)', async () => {
    const { b } = mk();
    const f = frame(7);
    b.offer(f, 'own', { relayed: true });
    await b.flush();
    expect(volunteerState()!.meteredUsedBytes).toBe(bytesOf(f));
  });
});

describe('item 1: the app gate uses the ledger reservations', () => {
  it('bridgeVolunteerGate reserves (one operation at a time), settles and releases', () => {
    const g = bridgeVolunteerGate(() => true);
    const p = g.reserve(1000, 'up', false, '7');
    expect(p).not.toBeNull();
    expect(g.reserve(10, 'down', false, 'tag:x')).toBeNull();
    g.settle(p!, 1000, 0);
    expect(volunteerState()!.meteredUsedBytes).toBe(1000);
    const q = g.reserve(10, 'down', false, 'tag:x');
    g.release(q!);
    expect(g.reserve(10, 'down', false, 'tag:x')).not.toBeNull();
  });

  it('while one operation holds its reservation, a batch of volunteer frames waits (own frames still go)', async () => {
    const g = bridgeVolunteerGate(() => true);
    const busy = g.reserve(10, 'down', false, 'tag:x');
    const { b, posts } = mk();
    const relayed = frame(7);
    const own = frame(1);
    b.offer(relayed, 'own', { relayed: true });
    b.offer(own, 'own');
    await b.flush();
    expect(posts.flat()).toEqual([own.id]);
    g.release(busy!);
    await b.flush();
    expect(posts.flat()).toContain(relayed.id);
  });
});

describe('item 1: foreign-tag polling', () => {
  const page = (n: number) => ({ status: 200, body: { ok: true, frames: [{ seq: n, f: encodeFrame(frame(90 + n, 'chat', FOREIGN_RT)) }], cursor: n, more: true } });

  it('every page is reserved and counted; Stop All during a page ends the poll and the page is not passed on', async () => {
    const { b, injected, gets } = mk({
      get: page,
      onGet: (n) => {
        if (n === 2) {
          // the user presses Stop All while page 2 is downloading
          require('@/mesh/relayAccounting/volunteerLedger').volunteerLedger().stopAll();
          b.purgeVolunteer();
        }
      },
    });
    await b.poll(FOREIGN_RT, false);
    expect(gets()).toBe(2);
    expect(injected).toHaveLength(1); // page 1 only
    expect(volunteerState()!.meteredUsedBytes).toBeGreaterThan(0); // both pages' bytes were counted
  });

  it('with less left of the allowance than one page bound, no foreign page is requested', async () => {
    const { b, gets } = mk({ get: page });
    recordVolunteerData(100 * MB - 1000, 'down', false, 'earlier');
    t += 3600_000;
    await b.poll(FOREIGN_RT, false);
    expect(gets()).toBe(0);
  });

  it('battery dropping below the minimum between pages stops the poll', async () => {
    const { b, gets } = mk({
      get: page,
      onGet: (n) => {
        if (n === 1) setVolunteerEnvironment({ batteryPct: 30 });
      },
    });
    await b.poll(FOREIGN_RT, false);
    expect(gets()).toBe(1);
  });
});

describe('item 3: gateway read receipts', () => {
  it('another own-group member\'s read frame is carried with consent and counted; another group\'s is refused', async () => {
    const { b, posts } = mk();
    const read = frame(7, 'read');
    expect(b.offer(read, 'own', { relayed: true })).toBe(true);
    await b.flush();
    expect(posts.flat()).toContain(read.id);
    expect(volunteerState()!.meteredUsedBytes).toBe(bytesOf(read));
    expect(b.offer(frame(9, 'read', FOREIGN_RT), 'foreign')).toBe(false);
  });

  it('without consent (or after Stop All) the member\'s read frame is not carried', () => {
    const { b } = mk();
    require('@/mesh/relayAccounting/volunteerLedger').volunteerLedger().stopAll();
    expect(b.offer(frame(7, 'read'), 'own', { relayed: true })).toBe(false);
  });
});

describe('item 4: live location over the bridge (chat_ctrl)', () => {
  it('chat_ctrl is a bridge channel: own live updates and the stop upload; downloaded ones are delivered', async () => {
    expect(BRIDGE_CHANNELS.has('chat_ctrl')).toBe(true);
    const ctrl = frame(5, 'chat_ctrl', OWN_RT);
    const { b, posts, injected } = mk({ get: () => ({ status: 200, body: { ok: true, frames: [{ seq: 1, f: encodeFrame(ctrl) }], cursor: 1, more: false } }) });
    const mine = frame(1, 'chat_ctrl');
    expect(b.offer(mine, 'own')).toBe(true);
    await b.flush();
    expect(posts.flat()).toContain(mine.id);
    await b.poll(OWN_RT, true);
    expect(injected.map((f) => f.id)).toContain(ctrl.id);
  });

  it('another member\'s chat_ctrl is volunteer: refused after Stop All', () => {
    const { b } = mk();
    require('@/mesh/relayAccounting/volunteerLedger').volunteerLedger().stopAll();
    expect(b.offer(frame(7, 'chat_ctrl'), 'own', { relayed: true })).toBe(false);
  });
});
