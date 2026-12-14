/**
 * §99 step 3 round 2 [REVIEW hajj low] (same rule for RoamMesh): dropRejectedReceipts ran for a read-only batch on
 * any HTTP status that was not OK / 401 / 429, so one Cloudflare 502/503 during a deploy discarded every queued
 * receipt and paused 'read' uploads for 6 h against an up-to-date Worker.
 *
 * Only an explicit refusal is an "older Worker": a 4xx, or a 200 whose ack counts rejected frames (that is how an old
 * Worker refuses an unknown channel per frame). A 5xx, a 408 or an incomplete ack is transient: the receipts stay
 * queued and are retried after a short read-only delay (30 s doubling to 5 min) that never touches the HTTP back-off
 * of chat and SOS uploads, and the 6 h pause is not set.
 */
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketCtorLike, type WebSocketLike } from '@/mesh/InternetBridge';
import { makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
let clock = 1_780_000_000_000;
const RT = routingTagFor(KEY, utcDayIndex(clock));
const env = (ts: number) => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: ts, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frame = (n: number, ch: MeshChannel): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, ch, env(clock)), rt: RT });

class Ws implements WebSocketLike {
  readyState = 3;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data?: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  constructor(public url: string) {}
  send() {}
  close() {
    this.readyState = 3;
  }
}

type Reply = { status: number; body?: unknown };
async function bridgeWith(replies: Reply[]) {
  const posts: string[] = [];
  const fetchFn = (async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST') {
      posts.push(init.body ?? '');
      const frames = JSON.parse(init.body ?? '{"frames":[]}').frames as unknown[];
      const r = replies.shift() ?? { status: 200 };
      const body = r.body ?? { ok: true, accepted: frames.length, duplicates: 0, rejected: 0 };
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => body } as unknown as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) } as unknown as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn,
    inject: () => undefined, now: () => clock, WebSocketCtor: Ws as unknown as WebSocketCtorLike,
  } as ConstructorParameters<typeof InternetBridge>[0]);
  b.setNetwork(true, 'wifi');
  b.setOwnGroup(KEY);
  await b.tick();
  posts.length = 0;
  return { b, posts };
}

describe('round 2: a transient 5xx never drops or pauses read receipts', () => {
  beforeEach(() => {
    clock = 1_780_000_000_000;
  });

  for (const status of [500, 502, 503, 504, 408]) {
    it(`HTTP ${status}: the receipt stays queued and goes out on a later flush; no 6 h pause`, async () => {
      const { b, posts } = await bridgeWith([{ status }, { status: 200 }]);
      expect(b.offer(frame(1, 'read'), 'own')).toBe(true);
      await b.flush();
      expect(posts).toHaveLength(1);
      expect(b.offer(frame(2, 'read'), 'own')).toBe(true); // not paused: new receipts are still accepted
      await b.flush(); // inside the short retry delay: nothing is sent
      expect(posts).toHaveLength(1);
      clock += 31_000;
      await b.flush();
      expect(posts).toHaveLength(2);
      expect(posts[1]).toContain('frame_00000001');
      expect(posts[1]).toContain('frame_00000002');
    });
  }

  it('an incomplete ack (200 without ok) is transient too', async () => {
    const { b, posts } = await bridgeWith([{ status: 200, body: {} }, { status: 200 }]);
    b.offer(frame(3, 'read'), 'own');
    await b.flush();
    clock += 31_000;
    expect(b.offer(frame(4, 'read'), 'own')).toBe(true);
    await b.flush();
    expect(posts[1]).toContain('frame_00000003');
  });

  it('chat and SOS uploads are not delayed by a read-only 5xx', async () => {
    const { b, posts } = await bridgeWith([{ status: 503 }, { status: 200 }]);
    b.offer(frame(5, 'read'), 'own');
    b.offer(frame(6, 'chat'), 'own');
    await b.flush(); // read batch first -> 503
    await b.flush(); // chat goes at once
    expect(posts).toHaveLength(2);
    expect(posts[1]).toContain('frame_00000006');
    expect(posts[1]).not.toContain('frame_00000005');
  });

  it('repeated 5xx back off (doubling, capped), and success resets it', async () => {
    const { b, posts } = await bridgeWith([{ status: 503 }, { status: 503 }, { status: 200 }, { status: 503 }]);
    b.offer(frame(7, 'read'), 'own');
    await b.flush(); // 503 -> wait 30 s
    clock += 31_000;
    await b.flush(); // 503 -> wait 60 s
    expect(posts).toHaveLength(2);
    clock += 31_000;
    await b.flush();
    expect(posts).toHaveLength(2); // still inside the doubled delay
    clock += 30_000;
    await b.flush(); // 200
    expect(posts).toHaveLength(3);
    b.offer(frame(8, 'read'), 'own');
    await b.flush(); // 503 again -> back to 30 s, not 120 s
    clock += 31_000;
    await b.flush();
    expect(posts).toHaveLength(5);
  });

  it('an explicit refusal still drops and pauses: 4xx, or a 200 ack with rejected frames', async () => {
    for (const reply of [{ status: 400 }, { status: 200, body: { ok: true, accepted: 0, duplicates: 0, rejected: 1 } }] as Reply[]) {
      clock = 1_780_000_000_000;
      const { b, posts } = await bridgeWith([reply]);
      b.offer(frame(9, 'read'), 'own');
      await b.flush();
      expect(posts).toHaveLength(1);
      expect(b.offer(frame(10, 'read'), 'own')).toBe(false); // paused 6 h
      clock += 6 * 60 * 60 * 1000 + 1;
      expect(b.offer(frame(11, 'read'), 'own')).toBe(true);
    }
  });
});
