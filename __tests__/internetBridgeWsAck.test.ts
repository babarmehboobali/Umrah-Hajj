/**
 * Stage 1 item 6 (port of the RoamMesh fix): a batch sent over the WebSocket was counted as uploaded the moment
 * ws.send() returned, without the bridge's ack. A socket that dropped right after the send (or a bridge that rejected
 * the frames) lost the batch for good: it had left the queue and its ids were marked handled. Now the batch stays
 * queued until a complete ack arrives; no ack within 10 s, a partial ack or a closed socket sends it again over HTTP.
 */
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike, type WebSocketCtorLike } from '@/mesh/InternetBridge';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
let clock = 1_780_000_000_000;
const RT = routingTagFor(KEY, utcDayIndex(clock));
const env = (ts: number) => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: ts, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frameN = (n: number): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, 'chat', env(clock)), rt: RT });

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

async function openBridge() {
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
  return { b, ws, posts };
}

describe('Stage 1: WebSocket uploads wait for the bridge ack', () => {
  beforeEach(() => {
    clock = 1_780_000_000_000;
  });

  it('not uploaded until the ack; a complete ack commits the batch', async () => {
    const { b, ws } = await openBridge();
    expect(b.offer(frameN(1), 'own')).toBe(true);
    await b.flush();
    expect(ws.ups()).toHaveLength(1);
    expect(b.getStats().uploaded).toBe(0);
    expect(b.offer(frameN(1), 'own')).toBe(false); // still queued, not lost and not doubled
    ws.onmessage?.({ data: JSON.stringify({ t: 'ack', accepted: 1, duplicates: 0, rejected: 0 }) });
    expect(b.getStats().uploaded).toBe(1);
  });

  it('a socket that closes before the ack: the batch is sent again over HTTP', async () => {
    const { b, ws, posts } = await openBridge();
    b.offer(frameN(2), 'own');
    await b.flush();
    ws.readyState = 3;
    ws.onclose?.({});
    expect(b.getStats().uploaded).toBe(0);
    await b.flush();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('frame_00000002');
    expect(b.getStats().uploaded).toBe(1);
  });

  it('no ack within 10 s: the socket is dropped and the batch goes over HTTP', async () => {
    const { b, ws, posts } = await openBridge();
    b.offer(frameN(3), 'own');
    await b.flush();
    clock += 5_000;
    await b.flush();
    expect(posts).toHaveLength(0); // still waiting
    clock += 6_000;
    await b.flush();
    expect(ws.readyState).toBe(3);
    expect(posts).toHaveLength(1);
    expect(b.getStats().uploaded).toBe(1);
  });

  it('a partial ack (some rejected) commits nothing; the batch is sent again over HTTP', async () => {
    const { b, ws, posts } = await openBridge();
    b.offer(frameN(4), 'own');
    b.offer(frameN(5), 'own');
    await b.flush();
    ws.onmessage?.({ data: JSON.stringify({ t: 'ack', accepted: 1, duplicates: 0, rejected: 1 }) });
    expect(b.getStats().uploaded).toBe(0);
    clock += 61_000; // past the HTTP back-off the partial ack set
    await b.flush();
    expect(posts).toHaveLength(1);
    expect(b.getStats().uploaded).toBe(2);
  });
});
