/**
 * Stage 1 round 3 (R3-HJ3): 'online' held whenever wsConnected was true. A pong updated lastOkMs, but nothing ever
 * noticed a missing pong, and ws.send('ping') on a half-open socket does not throw. While wsConnected, HTTP polling of
 * the own tag is skipped, so a silently dead WebSocket kept "Internet bridge on" / "Messages go over the internet
 * bridge" and missed every frame. Now a ping that gets no answer (pong or any other message) within the deadline marks
 * the socket dead: it is closed, the own tag is polled over HTTP again, the status follows the HTTP results, and the
 * socket reconnects with back-off.
 */
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike, type WebSocketCtorLike } from '@/mesh/InternetBridge';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
let clock = 1_780_000_000_000;
const RT = routingTagFor(KEY, utcDayIndex(clock));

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
    this.sent.push(d); // a half-open socket: send never throws, nothing ever arrives
  }
  close() {
    this.readyState = 3; // no onclose either: the peer is gone
  }
  pings() {
    return this.sent.filter((s) => s === 'ping').length;
  }
}

// Keep the simulated requests pending through the last assertion, then let the real
// poll cleanup cancel its deadline. Never leave a mock fetch permanently unresolved.
const stalledRequests = new Set<() => void>();
afterEach(async () => {
  if (!stalledRequests.size) return;
  for (const finish of stalledRequests) finish();
  stalledRequests.clear();
  await new Promise<void>(resolve => setImmediate(resolve));
});

async function openBridge(httpWorks: boolean | 'hang', network: 'wifi' | 'cellular' = 'wifi') {
  Ws.all = [];
  const gets: string[] = [];
  const fetchFn = (async (url: string, init?: { method?: string }) => {
    if (init?.method !== 'POST') gets.push(url);
    if (httpWorks === 'hang') return new Promise<Response>((_, reject) => {
      stalledRequests.add(() => reject(new Error('test request closed after assertions')));
    });
    if (!httpWorks) throw new Error('network down');
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) } as unknown as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => {}, now: () => clock, WebSocketCtor: Ws as unknown as WebSocketCtorLike });
  if (network === 'cellular') b.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: false, tier: 'free' });
  b.setNetwork(true, network);
  b.setOwnGroup(KEY);
  await b.tick();
  const ws = Ws.all[0]!;
  ws.readyState = 1;
  ws.onopen?.({});
  await b.tick();
  const ownGets = () => gets.filter((u) => u.includes(`rt=${encodeURIComponent(RT)}`) || u.includes(`rt=${RT}`)).length;
  return { b, ws, ownGets };
}

async function step(b: InternetBridge, ms: number, every = 5_000) {
  for (let t = 0; t < ms; t += every) {
    clock += every;
    await b.tick();
  }
}

describe('R3-HJ3: a WebSocket that stops answering pings is treated as dead', () => {
  beforeEach(() => {
    clock = 1_780_000_000_000;
  });

  it('no pong after a ping: socket closed, status leaves "online", own tag polled over HTTP, reconnect with back-off', async () => {
    const { b, ws, ownGets } = await openBridge(false);
    expect(b.getStats()).toMatchObject({ wsConnected: true, status: 'online' });
    await step(b, 60_000);
    expect(ws.pings()).toBe(1);
    const before = ownGets();
    await step(b, 25_000); // past the pong deadline
    expect(ws.readyState).toBe(3);
    expect(b.getStats().wsConnected).toBe(false);
    expect(b.getStats().status).toBe('connecting'); // no fresh success anywhere: not "Internet bridge on"
    expect(b.getStats().errors).toBeGreaterThan(0);
    expect(ownGets()).toBeGreaterThan(before); // missed frames are fetched over HTTP again
    await step(b, 10_000); // first back-off step (5 s) has passed
    expect(Ws.all.length).toBe(2);
  });

  it('a pong in time keeps the socket; the next ping cycle starts again', async () => {
    const { b, ws, ownGets } = await openBridge(true);
    await step(b, 60_000);
    expect(ws.pings()).toBe(1);
    clock += 1_000;
    ws.onmessage?.({ data: 'pong' });
    const before = ownGets();
    await step(b, 55_000);
    expect(ws.readyState).toBe(1);
    expect(b.getStats()).toMatchObject({ wsConnected: true, status: 'online' });
    expect(ownGets()).toBe(before); // still no HTTP polling of the own tag while the socket is alive
    await step(b, 10_000);
    expect(ws.pings()).toBe(2);
    expect(Ws.all.length).toBe(1);
  });

  it('any message from the bridge after the ping also proves the socket alive', async () => {
    const { b, ws } = await openBridge(true);
    await step(b, 60_000);
    ws.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: [], head: 0 }) });
    await step(b, 30_000);
    expect(ws.readyState).toBe(1);
    expect(b.getStats().wsConnected).toBe(true);
  });

  it('with HTTP working after the dead socket, the status is honest from the HTTP results', async () => {
    const { b, ws } = await openBridge(true);
    await step(b, 90_000);
    expect(ws.readyState).toBe(3);
    expect(b.getStats().wsConnected).toBe(false);
    expect(b.getStats().status).toBe('online'); // HTTP polls succeed: the bridge still delivers
  });

  // Stage 1 round 4 (review): the last pong refreshed lastOkMs, and 'online' held while it was within two own-tag poll
  // intervals: 60 s on Wi-Fi but 120 s on cellular, so on cellular "Internet bridge on" outlived the dead socket by
  // ~40 s even with every HTTP poll failing or hanging. Only a live socket or a fresh HTTP success counts now.
  it.each([
    ['cellular, HTTP failing', 'cellular', false],
    ['cellular, HTTP hanging', 'cellular', 'hang'],
    ['Wi-Fi, HTTP hanging', 'wifi', 'hang'],
  ] as const)('%s: status leaves "online" the moment the socket is declared dead', async (_label, network, http) => {
    const { b, ws } = await openBridge(http, network);
    await step(b, 60_000);
    expect(ws.pings()).toBe(1);
    clock += 1_000;
    ws.onmessage?.({ data: 'pong' }); // last sign of life: refreshes lastOkMs
    await step(b, 60_000); // next ping
    expect(b.getStats().status).toBe('online');
    const seen: string[] = [];
    (b as unknown as { onStats?: (s: { status: string }) => void }).onStats = (s) => seen.push(s.status);
    await step(b, 25_000); // past the pong deadline, well inside the old 120 s cellular window
    expect(ws.readyState).toBe(3);
    expect(b.getStats().status).toBe('connecting');
    expect(seen).toContain('connecting');
    expect(b.getStats().lastOkMs).toBeGreaterThan(0); // the stats still show when the bridge last answered
  });

  it('cellular with HTTP working: back to "online" from the HTTP result in the same tick', async () => {
    const { b, ws } = await openBridge(true, 'cellular');
    await step(b, 85_000);
    expect(ws.readyState).toBe(3);
    await Promise.resolve();
    expect(b.getStats().status).toBe('online');
  });

  // Round 4 (RoamMesh review, same code here): onopen reset the back-off, so a path that passes the upgrade and then
  // drops every frame reconnected every ~85 s for ever. The back-off is reset only once the bridge has answered.
  it('a socket that opens but never answers does not reset the back-off: reconnects get further apart', async () => {
    const { b } = await openBridge(false);
    const gaps: number[] = [];
    let closedAt = 0;
    for (let cycle = 0; cycle < 3; cycle++) {
      const ws = Ws.all[Ws.all.length - 1]!;
      while (ws.readyState !== 3) await step(b, 1_000, 1_000);
      closedAt = clock;
      const n = Ws.all.length;
      while (Ws.all.length === n) await step(b, 1_000, 1_000);
      gaps.push(clock - closedAt);
      const next = Ws.all[Ws.all.length - 1]!;
      next.readyState = 1;
      next.onopen?.({});
    }
    expect(gaps[1]!).toBeGreaterThan(gaps[0]!);
    expect(gaps[2]!).toBeGreaterThan(gaps[1]!);
  });

  it('once the bridge answers on the new socket, the back-off starts over', async () => {
    const { b, ws } = await openBridge(false);
    while (ws.readyState !== 3) await step(b, 1_000, 1_000);
    while (Ws.all.length === 1) await step(b, 1_000, 1_000);
    const ws2 = Ws.all[1]!;
    ws2.readyState = 1;
    ws2.onopen?.({});
    ws2.onmessage?.({ data: JSON.stringify({ t: 'frames', frames: [], head: 0 }) });
    while (ws2.readyState !== 3) await step(b, 1_000, 1_000);
    const closedAt = clock;
    while (Ws.all.length === 2) await step(b, 1_000, 1_000);
    expect(clock - closedAt).toBeLessThanOrEqual(6_000); // first step (5 s) again
  });
});
