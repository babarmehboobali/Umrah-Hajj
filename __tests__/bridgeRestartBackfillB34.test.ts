/**
 * B3.4 task A (device D2): a frame stored at the Worker while a member's app was stopped was not shown after restart.
 * The WebSocket sync reply is one page (the Worker's limit is 50) with `more`; the app ignored `more`, and the next
 * live broadcast (a much higher seq) moved the cursor past everything between the first page and the live frame, so
 * those frames were never fetched (the own-tag HTTP poll does not run while the socket is up). Now the app pages the
 * sync to the end, and live frames that arrive meanwhile are delivered without moving the cursor past the gap.
 */
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike, type WebSocketCtorLike } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type WireFrame } from '@/mesh/MeshProtocol';

const NOW = 1_780_000_000_000;
const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const RT = routingTagFor(KEY, utcDayIndex(NOW));
const env = () => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: NOW - 60_000, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frameN = (n: number): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, 'chat', env()), rt: RT });
const stored = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ seq: from + i, f: encodeFrame(frameN(from + i)) }));

function harness() {
  const sockets: Array<WebSocketLike & { sent: string[]; readyState: number }> = [];
  class Ws implements WebSocketLike {
    readyState = 0;
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data?: unknown }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    sent: string[] = [];
    constructor(public url: string) {
      sockets.push(this as never);
    }
    send(d: string) {
      this.sent.push(d);
    }
    close() {
      this.readyState = 3;
    }
  }
  const injected: WireFrame[] = [];
  const fetchFn = (async () => ({ ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) })) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: (f) => void injected.push(f), now: () => NOW, WebSocketCtor: Ws as unknown as WebSocketCtorLike });
  b.setNetwork(true, 'wifi');
  b.setOwnGroup(KEY);
  return { b, sockets, injected };
}
const syncs = (ws: { sent: string[] }) => ws.sent.filter((s) => s.startsWith('{')).map((s) => JSON.parse(s)).filter((m) => m.t === 'sync');
const flushAsync = () => new Promise((r) => setImmediate(r));

describe('after a restart, everything stored while the app was down is fetched', () => {
  it('the sync is paged to the end; a live frame during the sync does not skip the gap', async () => {
    const { b, sockets, injected } = harness();
    await b.tick();
    const ws = sockets[0]!;
    ws.readyState = 1;
    ws.onopen?.({});
    expect(syncs(ws)[0]).toMatchObject({ t: 'sync', after: 0 });
    // page 1 of 120 frames stored while the app was stopped
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(1, 50), cursor: 50, more: true, head: 120 }) });
    // a live broadcast arrives before page 2
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(121, 121) }) });
    await flushAsync();
    expect(syncs(ws).map((m) => m.after)).toEqual([0, 50]);
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(51, 100), cursor: 100, more: true, head: 121 }) });
    await flushAsync();
    expect(syncs(ws).map((m) => m.after)).toEqual([0, 50, 100]);
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(101, 121), cursor: 121, more: false, head: 121 }) });
    await flushAsync();
    expect(syncs(ws)).toHaveLength(3);
    const ids = new Set(injected.map((f) => f.id));
    expect(ids.size).toBe(121);
    expect(ids.has('frame_00000077')).toBe(true);
  });

  it('a socket that closes mid-sync resumes from the last page it finished, not from a live frame', async () => {
    const { b, sockets } = harness();
    await b.tick();
    const ws = sockets[0]!;
    ws.readyState = 1;
    ws.onopen?.({});
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(1, 50), cursor: 50, more: true, head: 200 }) });
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(200, 200) }) });
    await flushAsync();
    ws.readyState = 3;
    ws.onclose?.({});
    const cursor = (b as unknown as { tagCursors: Map<string, { after: number }> }).tagCursors.get(RT)!;
    expect(cursor.after).toBe(50);
  });

  it('after the sync finished, live frames move the cursor as before', async () => {
    const { b, sockets } = harness();
    await b.tick();
    const ws = sockets[0]!;
    ws.readyState = 1;
    ws.onopen?.({});
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(1, 3), cursor: 3, more: false, head: 3 }) });
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: stored(4, 4) }) });
    await flushAsync();
    const cursor = (b as unknown as { tagCursors: Map<string, { after: number }> }).tagCursors.get(RT)!;
    expect(cursor.after).toBe(4);
  });
});
