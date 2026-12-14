/**
 * Step 3 round 2 (device, Hajj): with the receiver in the background, the sender's DM read 'Waiting for connection'
 * although the receiver had already posted the notification; Delivered arrived 2-3 s after the receiver opened the app.
 *
 * Protocol (same in RoamMesh, P2PMeshBridge.onFrame): 'delivered' is the recipient phone's 'ack', sent on receipt of
 * every copy of an ackable message, whatever the app state. The receiver did send it on receipt: the ack frame was
 * queued in the internet bridge. But uploads only ran from the engine's 5 s setInterval tick, and React Native on
 * Android pauses JS timers while the host activity is paused (JavaTimerManager.onHostPause, no headless task), so the
 * queued ack waited until the app was opened (the next tick, 2-3 s later). The WebSocket message that brought the DM is
 * a native event and still runs JS, so a personal frame now asks for an upload at once (requestFlush), and an upload
 * that settles successfully continues while a personal frame is still queued, without timers.
 */
import * as fs from 'fs';
import * as path from 'path';
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike, type WebSocketCtorLike } from '@/mesh/InternetBridge';
import { makeFrame, type WireFrame, type MeshChannel } from '@/mesh/MeshProtocol';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const clock = 1_780_000_000_000;
const RT = routingTagFor(KEY, utcDayIndex(clock));
const env = (ts: number) => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: ts, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frame = (n: number, ch: MeshChannel = 'ack'): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, ch, env(clock)), rt: RT });
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
};

class Ws implements WebSocketLike {
  static all: Ws[] = [];
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data?: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  constructor(public url: string) {
    Ws.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
  }
  ups() {
    return this.sent.filter((s) => s.startsWith('{') && JSON.parse(s).t === 'up');
  }
}

/** HTTP-only bridge whose POST responses the test releases by hand (an upload 'in flight'). */
function httpBridge(status = 200) {
  const posts: string[] = [];
  const release: Array<() => void> = [];
  const fetchFn = (async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST') {
      posts.push(init.body ?? '');
      await new Promise<void>((r) => release.push(r));
      const n = JSON.parse(init.body ?? '{"frames":[]}').frames.length;
      return { ok: status < 400, status, json: async () => ({ ok: true, accepted: n, duplicates: 0, rejected: 0 }) } as unknown as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) } as unknown as Response;
  }) as unknown as typeof fetch;
  const volunteer = { allow: () => true, record: () => undefined, relayDownlink: () => true };
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => {}, now: () => clock, volunteer });
  b.setNetwork(true, 'wifi');
  b.setOwnGroup(KEY);
  return { b, posts, release };
}

describe('round 2: the delivery ack leaves on receipt, also with the app in the background (no timers)', () => {
  it('requestFlush uploads a queued personal ack at once, without waiting for the tick', async () => {
    const { b, posts, release } = httpBridge();
    expect(b.offer(frame(1), 'own')).toBe(true);
    b.requestFlush();
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('frame_00000001');
    release.shift()!();
    await settle();
    expect(b.getStats().uploaded).toBe(1);
  });

  it('an ack queued while an upload is in flight goes out when that upload settles', async () => {
    const { b, posts, release } = httpBridge();
    b.offer(frame(1, 'chat'), 'own');
    b.requestFlush();
    await settle();
    expect(posts).toHaveLength(1);
    b.offer(frame(2), 'own'); // the ack, queued while the first POST is in flight
    b.requestFlush();
    await settle();
    expect(posts).toHaveLength(1); // one upload at a time
    release.shift()!();
    await settle();
    expect(posts).toHaveLength(2);
    expect(posts[1]).toContain('frame_00000002');
    release.shift()!();
    await settle();
    expect(b.getStats().uploaded).toBe(2);
  });

  it('a failed upload does not loop: nothing is retried until the normal tick and back-off allow it', async () => {
    const { b, posts, release } = httpBridge(500);
    b.offer(frame(1, 'chat'), 'own');
    b.requestFlush();
    await settle();
    b.offer(frame(2), 'own');
    b.requestFlush();
    release.shift()!();
    await settle();
    expect(posts).toHaveLength(1);
  });

  it('without requestFlush nothing changes: offers still wait for the tick or an explicit flush', async () => {
    const { b, posts } = httpBridge();
    b.offer(frame(1), 'own');
    await settle();
    expect(posts).toHaveLength(0);
  });

  it('volunteer frames alone do not keep the drain going', async () => {
    const { b, posts, release } = httpBridge();
    b.offer(frame(1), 'own');
    b.requestFlush();
    await settle();
    b.offer(frame(2, 'chat'), 'own', { relayed: true }); // another member's frame (volunteer)
    release.shift()!();
    await settle();
    expect(posts).toHaveLength(1);
  });

  it('over the WebSocket: the ack queued behind an unacknowledged batch is sent when the bridge acks', async () => {
    Ws.all = [];
    const fetchFn = (async () => ({ ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) })) as unknown as typeof fetch;
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => {}, now: () => clock, WebSocketCtor: Ws as unknown as WebSocketCtorLike });
    b.setNetwork(true, 'wifi');
    b.setOwnGroup(KEY);
    await b.tick();
    const ws = Ws.all[0]!;
    ws.readyState = 1;
    ws.onopen?.({});
    b.offer(frame(1, 'chat'), 'own');
    b.requestFlush();
    await settle();
    expect(ws.ups()).toHaveLength(1);
    b.offer(frame(2), 'own');
    b.requestFlush();
    await settle();
    expect(ws.ups()).toHaveLength(1); // waits for the bridge's ack of the first batch
    ws.onmessage?.({ data: JSON.stringify({ t: 'ack', accepted: 1, duplicates: 0, rejected: 0 }) });
    await settle();
    expect(ws.ups()).toHaveLength(2);
    expect(ws.ups()[1]).toContain('frame_00000002');
  });
});

describe('round 2: the engine asks for the upload when it hands a personal frame to the bridge', () => {
  it('liveRouter.offerInternet calls requestFlush after a successful own offer', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    const m = src.match(/offerInternet: \(f\) => \{([\s\S]*?)\n {4}\},/);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/offer\(f, 'own'\)/);
    expect(m![1]).toMatch(/requestFlush\(\)/);
  });

  it('opens addressed group content before replying on the confidential acknowledgement path', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    const openAt = src.indexOf("const opened = this.openPrivateGroupBody(body, from");
    const ackAt = src.indexOf("ACKED_CHANNELS.has(ch) && shouldAckMessage(from, to, selfId)", openAt);
    const shownAt = src.indexOf('const thread = threadFor(from, to, selfId);', ackAt);
    expect(openAt).toBeGreaterThan(0);
    expect(ackAt).toBeGreaterThan(openAt);
    expect(shownAt).toBeGreaterThan(ackAt);
    expect(src.slice(openAt, ackAt)).toContain('if (!opened) return;');
    const ack = src.slice(ackAt, shownAt);
    expect(ack).toContain("{ audienceAck: msgId }, from, 'chat_ctrl'");
    expect(ack).toContain('else if (to === undefined) void this.sendAck([msgId])');
  });
});

describe('round 2: a socket closing before the ack resends over HTTP at once when the upload was asked for', () => {
  it('the queued ack goes over HTTP on close, without a tick', async () => {
    Ws.all = [];
    const posts: string[] = [];
    const fetchFn = (async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'POST') {
        posts.push(init.body ?? '');
        const n = JSON.parse(init.body ?? '{"frames":[]}').frames.length;
        return { ok: true, status: 200, json: async () => ({ ok: true, accepted: n, duplicates: 0, rejected: 0 }) } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) } as unknown as Response;
    }) as unknown as typeof fetch;
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => {}, now: () => clock, WebSocketCtor: Ws as unknown as WebSocketCtorLike });
    b.setNetwork(true, 'wifi');
    b.setOwnGroup(KEY);
    await b.tick();
    const ws = Ws.all[0]!;
    ws.readyState = 1;
    ws.onopen?.({});
    b.offer(frame(5), 'own');
    b.requestFlush();
    await settle();
    expect(ws.ups()).toHaveLength(1);
    ws.readyState = 3;
    ws.onclose?.({});
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('frame_00000005');
    expect(b.getStats().uploaded).toBe(1);
  });
});
