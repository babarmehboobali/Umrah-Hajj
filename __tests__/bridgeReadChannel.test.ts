/**
 * §99 step 3, residual R6 (cross-app parity): a sender reached only through the internet bridge never saw "Read"
 * because 'read' was a radio-only channel. RoamMesh and Hajj now both carry 'read' over the bridge (shared protocol
 * rule: channel name 'read', body { for: string[] <= 50, from: number } unchanged).
 * Compatibility (same rule as RoamMesh 34eb6cb): an old Worker refuses an unknown channel per frame
 * ("disallowed_channel"), and over the WebSocket a partial ack closes the socket for a minute. So 'read' frames go in
 * batches of their own, over HTTP only; a rejection drops just those receipts and pauses them for 6 h without touching
 * the HTTP back-off. Only own receipts are uploaded (never carried for other groups). Old phones drop 'read' frames
 * downloaded from the bridge (their BRIDGE_CHANNELS filter), so nothing changes for them.
 */
import * as fs from 'fs';
import * as path from 'path';
import { BRIDGE_CHANNELS, InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike, type WebSocketCtorLike } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
let clock = 1_780_000_000_000;
const RT = routingTagFor(KEY, utcDayIndex(clock));
const env = (ts: number) => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: ts, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frame = (n: number, ch: MeshChannel): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, ch, env(clock)), rt: RT });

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

async function openBridge(pollFrames: unknown[] = [], oldWorker = false) {
  Ws.all = [];
  const posts: string[] = [];
  const injected: WireFrame[] = [];
  const fetchFn = (async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST') {
      posts.push(init.body ?? '');
      const frames = JSON.parse(init.body ?? '{"frames":[]}').frames as Array<{ f: string }>;
      const rejected = oldWorker ? frames.filter((x) => JSON.parse(x.f).ch === 'read').length : 0;
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: frames.length - rejected, duplicates: 0, rejected }) } as unknown as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: pollFrames, cursor: pollFrames.length, more: false }) } as unknown as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn,
    inject: (f: WireFrame) => { injected.push(f); }, now: () => clock, WebSocketCtor: Ws as unknown as WebSocketCtorLike,
  } as ConstructorParameters<typeof InternetBridge>[0]);
  b.setNetwork(true, 'wifi');
  b.setOwnGroup(KEY);
  await b.tick();
  const ws = Ws.all[0]!;
  ws.readyState = 1;
  ws.onopen?.({});
  return { b, ws, posts, injected };
}

describe("R6: 'read' is a bridge channel in Hajj and in its Worker", () => {
  beforeEach(() => {
    clock = 1_780_000_000_000;
  });

  it('BRIDGE_CHANNELS has read (and still not the local-only channels)', () => {
    expect(BRIDGE_CHANNELS.has('read')).toBe(true);
    for (const ch of ['typing', 'hello', 'avatar', 'beacon_relay', 'media_hd', 'hist_sync'] as MeshChannel[]) expect(BRIDGE_CHANNELS.has(ch)).toBe(false);
  });

  it('an own read frame is uploaded over HTTP in a batch of its own; chat keeps the WebSocket', async () => {
    const { b, ws, posts } = await openBridge();
    expect(b.offer(frame(1, 'read'), 'own')).toBe(true);
    expect(b.offer(frame(2, 'chat'), 'own')).toBe(true);
    await b.flush();
    expect(ws.ups()).toHaveLength(0);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('frame_00000001');
    expect(posts[0]).not.toContain('frame_00000002');
    await b.flush();
    expect(ws.ups()).toHaveLength(1);
    expect(ws.ups()[0]).toContain('frame_00000002');
    expect(ws.readyState).toBe(1); // socket kept
  });

  it('read receipts are never carried for other groups', async () => {
    const { b } = await openBridge();
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer({ ...frame(5, 'read'), rt: routingTagFor('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=', utcDayIndex(clock)) }, 'foreign')).toBe(false);
  });

  it('an older Worker that rejects read: receipts dropped and paused 6 h; chat uploads are not delayed', async () => {
    const { b, ws, posts } = await openBridge([], true);
    ws.readyState = 3; // HTTP only, to see the back-off
    ws.onclose?.({});
    b.offer(frame(6, 'read'), 'own');
    await b.flush();
    expect(posts).toHaveLength(1);
    expect(b.offer(frame(7, 'read'), 'own')).toBe(false); // paused
    b.offer(frame(8, 'chat'), 'own');
    await b.flush(); // no HTTP back-off from the rejected receipts
    expect(posts).toHaveLength(2);
    expect(posts[1]).toContain('frame_00000008');
    clock += 6 * 60 * 60 * 1000 + 1;
    expect(b.offer(frame(9, 'read'), 'own')).toBe(true);
  });

  it('a batch without read frames still uses the WebSocket', async () => {
    const { b, ws, posts } = await openBridge();
    b.offer(frame(3, 'chat'), 'own');
    await b.flush();
    expect(ws.ups()).toHaveLength(1);
    expect(posts).toHaveLength(0);
  });

  it('a read frame downloaded from the bridge is injected', async () => {
    const f = frame(4, 'read');
    const { b, injected } = await openBridge([{ seq: 1, f: encodeFrame(f) }]);
    await b.poll(RT, true);
    expect(injected.map((x) => x.ch)).toContain('read');
  });

  it("the repo's Worker accepts read frames", () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'cloudflare/umrah-mesh-bridge/src/protocol.js'), 'utf8');
    const set = src.slice(src.indexOf('export const BRIDGE_CHANNELS'), src.indexOf(']);', src.indexOf('export const BRIDGE_CHANNELS')));
    expect(set).toMatch(/"read"/);
  });

  it('read receipts keep the privacy switch and the body shape shared with RoamMesh', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    const fn = src.slice(src.indexOf('async sendReadReceipts('), src.indexOf('async publishAvatar('));
    const privacy = fn.indexOf('privacyReadReceipts === false) return;');
    const bounded = fn.indexOf('for (const id of ids.slice(0, 50))');
    expect(privacy).toBeGreaterThan(0);
    expect(bounded).toBeGreaterThan(privacy);
    expect(fn).toContain("await this.transmit('read', { for: publicIds, from });");
    expect(fn).toContain('else if (msg.toId === from && msg.e2e)');
    expect(fn).toContain("await this.transmit('chat_ctrl', read.body);");
    expect(fn).not.toContain("this.transmit('read', { for: ids");
  });
});
