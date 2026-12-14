/**
 * Stage 1 N1: a phone kept its per-tag cursor across a bridge change. Hajj on B polled a fresh Worker with after=85
 * for an old tag and would have skipped every frame until that tag's sequence passed 85. The Worker now reports
 * `latest` (the highest sequence the room ever issued); a cursor above it means the room was reset, and the client
 * starts that tag over (after=0 plus the usual backfill window). Cursors are per InternetBridge instance, and an
 * instance is bound to one base URL, so a different bridge URL always starts at after=0.
 */
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike, type WebSocketCtorLike } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type WireFrame } from '@/mesh/MeshProtocol';

const NOW = 1_780_000_000_000;
const RT = routingTagFor('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', utcDayIndex(NOW));
const env = (ts: number) => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: ts, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frameN = (n: number): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, 'chat', env(NOW - 1000)), rt: RT });

interface Room { frames: Array<{ seq: number; f: string }>; latest: number | undefined; head?: number }

function server(room: () => Room) {
  const requests: URL[] = [];
  const fetchFn = (async (url: string) => {
    const u = new URL(url);
    requests.push(u);
    const after = Number(u.searchParams.get('after') ?? 0);
    const r = room();
    const frames = r.frames.filter((x) => x.seq > after);
    const body: Record<string, unknown> = { ok: true, rt: RT, frames, cursor: frames.length ? frames[frames.length - 1]!.seq : after, more: false };
    if (r.latest !== undefined) body.latest = r.latest;
    if (r.head !== undefined) body.head = r.head;
    return { ok: true, status: 200, json: async () => body } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetchFn, requests };
}

function bridge(fetchFn: typeof fetch, injected: WireFrame[], baseUrl = 'http://10.0.2.2:8787', WebSocketCtor?: WebSocketCtorLike) {
  const b = new InternetBridge({ baseUrl, appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: (f) => void injected.push(f), now: () => NOW, WebSocketCtor });
  b.setNetwork(true, 'wifi');
  return b;
}

describe('Stage 1 N1: bridge cursor after a bridge reset', () => {
  it('a cursor above the room latest restarts the tag from 0 and picks up the new room frames', async () => {
    let current: Room = { frames: [], latest: 85 };
    const { fetchFn, requests } = server(() => current);
    // The old bridge had 85 frames on this tag (cursor moves to 85).
    current = { frames: Array.from({ length: 85 }, (_, i) => ({ seq: i + 1, f: encodeFrame(frameN(i + 1)) })), latest: 85 };
    const injected: WireFrame[] = [];
    const b = bridge(fetchFn, injected);
    await b.poll(RT, true);
    expect(injected).toHaveLength(85);
    expect(requests[requests.length - 1]!.searchParams.get('after')).toBe('0');
    // Same URL, fresh Worker state: two new frames.
    current = { frames: [1001, 1002].map((n, i) => ({ seq: i + 1, f: encodeFrame(frameN(n)) })), latest: 2 };
    requests.length = 0;
    await b.poll(RT, true);
    expect(requests.map((u) => u.searchParams.get('after'))).toEqual(['85', '0']);
    expect(requests[1]!.searchParams.get('since')).not.toBeNull(); // the usual first-poll backfill window
    expect(injected.map((f) => f.id).slice(-2)).toEqual(['frame_00001001', 'frame_00001002']);
    // From now on the cursor follows the new room.
    requests.length = 0;
    await b.poll(RT, true);
    expect(requests.map((u) => u.searchParams.get('after'))).toEqual(['2']);
  });

  it('an older Worker without `latest` keeps the old behaviour (no reset)', async () => {
    let current: Room = { frames: [{ seq: 85, f: encodeFrame(frameN(85)) }], latest: undefined };
    const { fetchFn, requests } = server(() => current);
    const b = bridge(fetchFn, []);
    await b.poll(RT, true);
    current = { frames: [], latest: undefined };
    requests.length = 0;
    await b.poll(RT, true);
    expect(requests.map((u) => u.searchParams.get('after'))).toEqual(['85']);
  });

  it('a WebSocket sync reply with latest below the cursor re-syncs from 0', async () => {
    let current: Room = { frames: [{ seq: 85, f: encodeFrame(frameN(85)) }], latest: 85 };
    const { fetchFn } = server(() => current);
    const sockets: Array<WebSocketLike & { sent: string[] }> = [];
    class Ws implements WebSocketLike {
      readyState = 0;
      onopen: ((ev: unknown) => void) | null = null;
      onmessage: ((ev: { data?: unknown }) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onclose: ((ev: unknown) => void) | null = null;
      sent: string[] = [];
      constructor(public url: string) {
        sockets.push(this);
      }
      send(d: string) {
        this.sent.push(d);
      }
      close() {
        this.readyState = 3;
      }
    }
    const injected: WireFrame[] = [];
    const b = bridge(fetchFn, injected, 'http://10.0.2.2:8787', Ws as unknown as WebSocketCtorLike);
    b.setOwnGroup('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    await b.poll(RT, true); // cursor 85
    await b.tick();
    const ws = sockets[0]!;
    (ws as unknown as { readyState: number }).readyState = 1;
    ws.onopen?.({});
    expect(JSON.parse(ws.sent[0]!)).toMatchObject({ t: 'sync', after: 85 });
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: [], cursor: 85, latest: 1 }) });
    await new Promise((r) => setImmediate(r));
    const resync = JSON.parse(ws.sent[ws.sent.length - 1]!);
    expect(resync).toMatchObject({ t: 'sync', after: 0 });
    expect(typeof resync.since).toBe('number');
  });

  it('cursors belong to one bridge instance (one base URL): another URL starts at after=0', async () => {
    const { fetchFn, requests } = server(() => ({ frames: [{ seq: 85, f: encodeFrame(frameN(85)) }], latest: 85 }));
    await bridge(fetchFn, []).poll(RT, true);
    requests.length = 0;
    await bridge(fetchFn, [], 'http://127.0.0.1:8788').poll(RT, true);
    expect(requests[0]!.host).toBe('127.0.0.1:8788');
    expect(requests[0]!.searchParams.get('after')).toBe('0');
  });
});

/**
 * Shared bridge protocol rule (relay/BRIDGE_DEVICE_AUTH.md): the canonical field is `head` (the roammesh-bridge Worker
 * sends only `head`); `latest` is an alias. Cross-app on the roammesh-bridge Worker, Hajj read only `latest`, kept
 * polling after=97 while the new room's sequence was about 37, and missed every RoamMesh DM and receipt.
 */
describe('Stage 1 N1: the cursor high-water field is `head` (latest is an alias)', () => {
  function wsHarness() {
    const sockets: Array<WebSocketLike & { sent: string[] }> = [];
    class Ws implements WebSocketLike {
      readyState = 0;
      onopen: ((ev: unknown) => void) | null = null;
      onmessage: ((ev: { data?: unknown }) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onclose: ((ev: unknown) => void) | null = null;
      sent: string[] = [];
      constructor(public url: string) {
        sockets.push(this);
      }
      send(d: string) {
        this.sent.push(d);
      }
      close() {
        this.readyState = 3;
      }
    }
    return { sockets, Ws: Ws as unknown as WebSocketCtorLike };
  }

  it('HTTP: a roammesh-bridge style reply with only `head` below the cursor restarts the tag', async () => {
    let current: Room = { frames: Array.from({ length: 97 }, (_, i) => ({ seq: i + 1, f: encodeFrame(frameN(i + 1)) })), latest: undefined, head: 97 };
    const { fetchFn, requests } = server(() => current);
    const injected: WireFrame[] = [];
    const b = bridge(fetchFn, injected);
    await b.poll(RT, true);
    current = { frames: [{ seq: 1, f: encodeFrame(frameN(2001)) }], latest: undefined, head: 37 };
    requests.length = 0;
    await b.poll(RT, true);
    expect(requests.map((u) => u.searchParams.get('after'))).toEqual(['97', '0']);
    expect(requests[1]!.searchParams.get('since')).not.toBeNull();
    expect(injected[injected.length - 1]!.id).toBe('frame_00002001');
  });

  it('HTTP: `head` is canonical; when both are present, head decides', async () => {
    let current: Room = { frames: [{ seq: 85, f: encodeFrame(frameN(85)) }], latest: 85, head: 85 };
    const { fetchFn, requests } = server(() => current);
    const b = bridge(fetchFn, []);
    await b.poll(RT, true);
    current = { frames: [], latest: 1, head: 90 };
    requests.length = 0;
    await b.poll(RT, true);
    expect(requests.map((u) => u.searchParams.get('after'))).toEqual(['85']);
  });

  it('WebSocket: a frames reply with only `head` below the cursor re-syncs from 0', async () => {
    const current: Room = { frames: [{ seq: 85, f: encodeFrame(frameN(85)) }], latest: undefined, head: 85 };
    const { fetchFn } = server(() => current);
    const { sockets, Ws } = wsHarness();
    const b = bridge(fetchFn, [], 'http://10.0.2.2:8787', Ws);
    b.setOwnGroup('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    await b.poll(RT, true);
    await b.tick();
    const ws = sockets[0]!;
    (ws as unknown as { readyState: number }).readyState = 1;
    ws.onopen?.({});
    expect(JSON.parse(ws.sent[0]!)).toMatchObject({ t: 'sync', after: 85 });
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: [], cursor: 85, head: 3 }) });
    await new Promise((r) => setImmediate(r));
    expect(JSON.parse(ws.sent[ws.sent.length - 1]!)).toMatchObject({ t: 'sync', after: 0 });
  });
});
