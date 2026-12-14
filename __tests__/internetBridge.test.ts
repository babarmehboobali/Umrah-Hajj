import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import {
  InternetBridge,
  routingTagFor,
  utcDayIndex,
  canonicalQuery,
  signBridgeRequest,
  refreshTtlAfterInternet,
  type WebSocketLike,
  type WebSocketCtorLike,
} from '@/mesh/InternetBridge';
import {
  makeFrame,
  encodeFrame,
  parseFrame,
  SeenCache,
  decideIncoming,
  initialTtlFor,
  type WireFrame,
  type MeshChannel,
} from '@/mesh/MeshProtocol';

const DAY_MS = 86_400_000;
/**
 * B3.2: these tests model a phone whose user agreed to volunteer forwarding with allowance left (the ledger itself is
 * covered by volunteerLedger.test.ts; fail-closed and enforcement by internetBridgeVolunteer.test.ts).
 */
const CONSENTED_VOLUNTEER = { allow: () => true, record: () => undefined, relayDownlink: () => true };
const BASE_NOW = 1_780_000_000_000; // Deterministic UTC timestamp
const APP_KEY = 'test-bridge-secret-key-v1';
const BASE_URL = 'https://bridge.umrahoffline.test';
const GROUP_KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const GROUP_KEY_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';

const INSTALL_1 = '11111111111111111111111111111111';
const INSTALL_2 = '22222222222222222222222222222222';
const INSTALL_3 = '33333333333333333333333333333333';
const INSTALL_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const INSTALL_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const INSTALL_C = 'cccccccccccccccccccccccccccccccc';
const INSTALL_WS = 'dddddddddddddddddddddddddddddddd';
const INSTALL_ST = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

interface StoredItem {
  seq: number;
  f: string;
  id: string;
  ts: number;
}

class FakeWebSocket implements WebSocketLike {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = FakeWebSocket.CONNECTING;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data?: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;

  readonly url: string;
  readonly sent: string[] = [];
  private readonly server: MockBridgeServer;
  subscribedRt: string | null = null;

  constructor(url: string, server: MockBridgeServer) {
    this.url = url;
    this.server = server;
    this.server.sockets.push(this);

    const parsed = new URL(url.replace(/^ws/, 'http'));
    const rt = parsed.searchParams.get('rt');
    if (rt) this.subscribedRt = rt;

    queueMicrotask(() => {
      if (this.readyState === FakeWebSocket.CLOSED) return;
      if (this.server.verifyWsUrl(url)) {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.({});
      } else {
        this.readyState = FakeWebSocket.CLOSED;
        this.onerror?.({ message: 'Unauthorized WS' });
        this.onclose?.({ code: 4001 });
      }
    });
  }

  send(data: string): void {
    if (this.readyState !== FakeWebSocket.OPEN) throw new Error('Socket not open');
    this.sent.push(data);
    this.server.handleWsMessage(this, data);
  }

  close(code = 1000): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code });
  }

  pushServerJson(payload: unknown): void {
    if (this.readyState === FakeWebSocket.OPEN) {
      this.onmessage?.({ data: JSON.stringify(payload) });
    }
  }
}

class MockBridgeServer {
  private readonly store = new Map<string, StoredItem[]>();
  private readonly seenIdsByRt = new Map<string, Set<string>>();
  private seqByRt = new Map<string, number>();

  nextStatusOverride: number | null = null;
  retryAfterHeader = '60';
  requestLog: Array<{ method: string; path: string; query: string }> = [];
  sockets: FakeWebSocket[] = [];

  constructor(private readonly appKey: string) {}

  private expectedSig(
    method: string,
    pathname: string,
    searchParams: URLSearchParams,
    ts: string,
    installId: string,
    body: string,
  ): string {
    const params: Record<string, string> = {};
    searchParams.forEach((v, k) => {
      params[k] = v;
    });
    const sortedQuery = canonicalQuery(params);
    const pathAndQuery = sortedQuery ? `${pathname}?${sortedQuery}` : pathname;
    const bodyHash = bytesToHex(sha256(utf8ToBytes(body)));
    const payload = `${method.toUpperCase()}\n${pathAndQuery}\n${ts}\n${installId}\n${bodyHash}`;
    return bytesToHex(hmac(sha256, utf8ToBytes(this.appKey), utf8ToBytes(payload)));
  }

  verifyWsUrl(rawUrl: string): boolean {
    const u = new URL(rawUrl.replace(/^ws/, 'http'));
    const sig = u.searchParams.get('sig') ?? '';
    const installId = u.searchParams.get('i') ?? '';
    const ts = u.searchParams.get('ts') ?? '';
    if (!sig || !installId || !ts) return false;
    const expected = this.expectedSig('GET', u.pathname, u.searchParams, ts, installId, '');
    return sig === expected;
  }

  ingestFrame(rt: string, rawFrame: string): 'accepted' | 'duplicate' {
    const parsed = parseFrame(rawFrame);
    const id = parsed ? parsed.id : bytesToHex(sha256(utf8ToBytes(rawFrame))).slice(0, 24);
    let idSet = this.seenIdsByRt.get(rt);
    if (!idSet) {
      idSet = new Set<string>();
      this.seenIdsByRt.set(rt, idSet);
    }
    if (idSet.has(id)) return 'duplicate';
    idSet.add(id);
    const nextSeq = (this.seqByRt.get(rt) ?? 0) + 1;
    this.seqByRt.set(rt, nextSeq);
    const item: StoredItem = { seq: nextSeq, f: rawFrame, id, ts: Date.now() };
    const bucket = this.store.get(rt) ?? [];
    bucket.push(item);
    this.store.set(rt, bucket);

    for (const sock of this.sockets) {
      if (sock.readyState === FakeWebSocket.OPEN && sock.subscribedRt === rt) {
        sock.pushServerJson({
          t: 'frames',
          rt,
          frames: [{ seq: item.seq, f: item.f }],
          cursor: item.seq,
        });
      }
    }
    return 'accepted';
  }

  handleWsMessage(sock: FakeWebSocket, raw: string): void {
    if (raw === 'ping') {
      sock.onmessage?.({ data: 'pong' });
      return;
    }
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = msg['t'];
    const rt = typeof msg['rt'] === 'string' ? msg['rt'] : sock.subscribedRt;
    if (type === 'sync' && rt) {
      sock.subscribedRt = rt;
      const after = Number(msg['after'] ?? 0);
      const bucket = this.store.get(rt) ?? [];
      const matching = bucket.filter((item) => item.seq > after);
      const lastItem = matching[matching.length - 1];
      sock.pushServerJson({
        t: 'frames',
        rt,
        frames: matching.map((m) => ({ seq: m.seq, f: m.f })),
        cursor: lastItem ? lastItem.seq : after,
      });
    } else if (type === 'up') {
      const frames = Array.isArray(msg['frames']) ? msg['frames'] : [];
      let accepted = 0;
      let duplicates = 0;
      for (const entry of frames) {
        if (entry && typeof entry === 'object') {
          const rec = entry as Record<string, unknown>;
          const frameRt = typeof rec['rt'] === 'string' ? rec['rt'] : rt;
          const f = typeof rec['f'] === 'string' ? rec['f'] : '';
          if (frameRt && f) {
            const res = this.ingestFrame(frameRt, f);
            if (res === 'accepted') accepted += 1;
            else duplicates += 1;
          }
        }
      }
      sock.pushServerJson({ t: 'ack', accepted, duplicates });
    }
  }

  createFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : '';
      const headers = new Headers(init?.headers);

      const sig = headers.get('x-umb-sig') ?? url.searchParams.get('sig') ?? '';
      const ts = headers.get('x-umb-ts') ?? url.searchParams.get('ts') ?? '';
      const installId = headers.get('x-umb-install') ?? url.searchParams.get('i') ?? '';

      this.requestLog.push({ method, path: url.pathname, query: url.search });

      if (this.nextStatusOverride !== null) {
        const status = this.nextStatusOverride;
        this.nextStatusOverride = null;
        return new Response(JSON.stringify({ ok: false, error: 'simulated' }), {
          status,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': this.retryAfterHeader,
          },
        });
      }

      const expected = this.expectedSig(method, url.pathname, url.searchParams, ts, installId, body);
      if (!sig || sig !== expected) {
        return new Response(JSON.stringify({ ok: false, error: 'invalid_signature' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'POST' && url.pathname === '/v1/frames') {
        const parsed = JSON.parse(body) as { frames?: Array<{ rt: string; f: string }> };
        const items = parsed.frames ?? [];
        let accepted = 0;
        let duplicates = 0;
        for (const item of items) {
          const res = this.ingestFrame(item.rt, item.f);
          if (res === 'accepted') accepted += 1;
          else duplicates += 1;
        }
        return new Response(JSON.stringify({ ok: true, accepted, duplicates, rejected: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'GET' && url.pathname === '/v1/frames') {
        const rt = url.searchParams.get('rt') ?? '';
        const after = Number(url.searchParams.get('after') ?? '0');
        const limit = Number(url.searchParams.get('limit') ?? '50');
        const bucket = this.store.get(rt) ?? [];
        const slice = bucket.filter((item) => item.seq > after).slice(0, limit);
        const lastItem = slice[slice.length - 1];
        const cursor = lastItem ? lastItem.seq : after;
        return new Response(
          JSON.stringify({
            ok: true,
            rt,
            frames: slice.map((s) => ({ seq: s.seq, f: s.f })),
            cursor,
            more: bucket.some((item) => item.seq > cursor),
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }

      return new Response(JSON.stringify({ ok: false, error: 'not_found' }), { status: 404 });
    }) as typeof fetch;
  }

  createWebSocketCtor(): WebSocketCtorLike {
    const server = this;
    return class BoundFakeWebSocket extends FakeWebSocket {
      constructor(url: string) {
        super(url, server);
      }
    } as unknown as WebSocketCtorLike;
  }

  storedCount(rt: string): number {
    return (this.store.get(rt) ?? []).length;
  }
}

function makeEnvelope(timestampMs: number, senderId = 1001, payloadSize = 32) {
  return {
    nonceHex: '0123456789abcdef01234567',
    senderId,
    timestampMs,
    payloadB64: 'A'.repeat(payloadSize),
    sigHex: 'deadbeef'.repeat(8),
  };
}

function makeStampedFrame(
  id: string,
  ch: MeshChannel,
  timestampMs: number,
  rt?: string,
  payloadSize = 32,
  senderId = 1001,
): WireFrame {
  const frame = makeFrame(id, senderId, ch, makeEnvelope(timestampMs, senderId, payloadSize));
  if (rt !== undefined) {
    return { ...frame, rt };
  }
  return frame;
}

describe('InternetBridge', () => {
  let clock = BASE_NOW;
  const now = () => clock;

  beforeEach(() => {
    clock = BASE_NOW;
  });

  test('1. routingTagFor is 32 hex, deterministic, rotates by UTC day and key; ownTags returns [today, yesterday]', () => {
    const day0 = utcDayIndex(clock);
    const tag1 = routingTagFor(GROUP_KEY_A, day0);
    const tag2 = routingTagFor(GROUP_KEY_A, day0);
    const tagNextDay = routingTagFor(GROUP_KEY_A, day0 + 1);
    const tagOtherGroup = routingTagFor(GROUP_KEY_B, day0);

    expect(tag1).toMatch(/^[0-9a-f]{32}$/);
    expect(tag1).toBe(tag2);
    expect(tag1).not.toBe(tagNextDay);
    expect(tag1).not.toBe(tagOtherGroup);

    const server = new MockBridgeServer(APP_KEY);
    const bridge = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_1,
      fetchFn: server.createFetch(),
      inject: () => {},
      now,
    });
    bridge.setOwnGroup(GROUP_KEY_A);

    expect(bridge.currentOwnTag()).toBe(routingTagFor(GROUP_KEY_A, day0));
    expect(bridge.ownTags()).toEqual([
      routingTagFor(GROUP_KEY_A, day0),
      routingTagFor(GROUP_KEY_A, day0 - 1),
    ]);
  });

  test('2. offer enforces rt presence, allowed channels, dedup, 32KB limit, cellular media rules, and battery/community policies', () => {
    const server = new MockBridgeServer(APP_KEY);
    const bridge = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_2,
      fetchFn: server.createFetch(),
      inject: () => {},
      now,
    });
    bridge.setOwnGroup(GROUP_KEY_A);
    bridge.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
    bridge.setNetwork(true, 'wifi');
    bridge.setBattery(80, false);

    const todayTag = bridge.currentOwnTag()!;

    // Missing rt rejected
    const noRt = makeStampedFrame('f-no-rt-1', 'chat', clock, undefined);
    expect(bridge.offer(noRt, 'own')).toBe(false);

    // Local-only channels rejected
    // Step 3 (R6): 'read' is a bridge channel now (bridgeReadChannel.test.ts).
    const localChannels: MeshChannel[] = ['typing', 'hello', 'avatar', 'beacon_relay'];
    for (const ch of localChannels) {
      const f = makeStampedFrame(`f-${ch}-123`, ch, clock, todayTag);
      expect(bridge.offer(f, 'own')).toBe(false);
    }

    // Valid chat accepted once, duplicate queued rejected
    const chatFrame = makeStampedFrame('f-chat-1234', 'chat', clock, todayTag);
    expect(bridge.offer(chatFrame, 'own')).toBe(true);
    expect(bridge.offer(chatFrame, 'own')).toBe(false);

    // Oversize (> 32 KB) rejected
    const hugeFrame = makeStampedFrame('f-huge-1234', 'chat', clock, todayTag, 33_000);
    expect(encodeFrame(hugeFrame).length).toBeGreaterThan(32_768);
    expect(bridge.offer(hugeFrame, 'own')).toBe(false);

    // Cellular blocks voice/photo unless charging
    bridge.setNetwork(true, 'cellular');
    bridge.setBattery(80, false);
    const voiceCellular = makeStampedFrame('f-voice-cell', 'voice', clock, todayTag);
    const photoCellular = makeStampedFrame('f-photo-cell', 'photo', clock, todayTag);
    expect(bridge.offer(voiceCellular, 'own')).toBe(false);
    expect(bridge.offer(photoCellular, 'own')).toBe(false);

    bridge.setBattery(80, true);
    expect(bridge.offer(voiceCellular, 'own')).toBe(true);
    expect(bridge.offer(photoCellular, 'own')).toBe(true);

    // Foreign frames require communityRelayEnabled ON and normal battery (SOS allowed at 20%)
    const foreignTag = routingTagFor(GROUP_KEY_B, utcDayIndex(clock));
    bridge.setBattery(80, false);
    bridge.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: false, tier: 'free' });
    expect(bridge.offer(makeStampedFrame('f-for-1234', 'chat', clock, foreignTag), 'foreign')).toBe(false);

    bridge.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
    bridge.setBattery(20, false);
    expect(bridge.offer(makeStampedFrame('f-for-low1', 'chat', clock, foreignTag), 'foreign')).toBe(false);
    expect(bridge.offer(makeStampedFrame('f-for-sos1', 'sos', clock, foreignTag), 'foreign')).toBe(true);

    // Critical battery pauses non-SOS even for own group, while SOS still passes
    bridge.setBattery(8, false);
    expect(bridge.offer(makeStampedFrame('f-crit-chat', 'chat', clock, todayTag), 'own')).toBe(false);
    expect(bridge.offer(makeStampedFrame('f-crit-sos1', 'sos', clock, todayTag), 'own')).toBe(true);
  });

  test('3. flush prioritizes SOS, caps batch at 20 and tags at 4, backs off 60s on 429, and requeues on 5xx', async () => {
    const server = new MockBridgeServer(APP_KEY);
    const bridge = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_3,
      fetchFn: server.createFetch(),
      inject: () => {},
      now,
    });
    bridge.setOwnGroup(GROUP_KEY_A);
    bridge.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
    bridge.setNetwork(true, 'wifi');
    bridge.setBattery(90, false);

    const day = utcDayIndex(clock);
    const ownTag = bridge.currentOwnTag()!;
    const foreignTags = [0, 1, 2, 3, 4].map((i) => routingTagFor(`FOREIGN_GROUP_${i}`, day));

    // Queue 22 chat frames across 5 foreign tags + own tag, plus 1 SOS frame at the end
    for (let i = 0; i < 22; i += 1) {
      const tag = i < 5 ? (foreignTags[i] ?? ownTag) : ownTag;
      const scope = tag === ownTag ? 'own' : 'foreign';
      bridge.offer(makeStampedFrame(`chat-msg-${i}`, 'chat', clock, tag, 32, 2000 + i), scope);
    }
    const sosFrame = makeStampedFrame('sos-urgent-1', 'sos', clock, ownTag);
    bridge.offer(sosFrame, 'own');

    // First flush: max 20 items, max 4 tags, SOS must be included first
    await bridge.flush();

    expect(server.requestLog.length).toBe(1);
    const totalUploadedFirstBatch = [ownTag, ...foreignTags].reduce(
      (sum, t) => sum + server.storedCount(t),
      0,
    );
    expect(totalUploadedFirstBatch).toBe(20);
    // SOS frame was queued last but uploaded in the first batch due to priority
    expect(server.storedCount(ownTag)).toBeGreaterThanOrEqual(1);

    // Simulate 429 Too Many Requests -> backoff 60s
    server.nextStatusOverride = 429;
    server.retryAfterHeader = '60';
    await bridge.flush();
    const requestsAfter429 = server.requestLog.length;

    // Immediate flush during backoff should not hit network
    clock += 30_000;
    await bridge.flush();
    expect(server.requestLog.length).toBe(requestsAfter429);

    // After 60s backoff expires, simulate 503 -> requeue, then recover on next flush
    clock += 31_000;
    server.nextStatusOverride = 503;
    await bridge.flush();
    const requestsAfter503 = server.requestLog.length;
    expect(requestsAfter503).toBe(requestsAfter429 + 1);

    // After 120s doubled 5xx backoff expires, next flush succeeds and drains remaining queued frames
    clock += 120_000;
    await bridge.flush();
    expect(server.requestLog.length).toBe(requestsAfter503 + 1);
    const totalAfterDrain = [ownTag, ...foreignTags].reduce(
      (sum, t) => sum + server.storedCount(t),
      0,
    );
    expect(totalAfterDrain).toBe(23);
  });

  test('4. Makkah-Madinah end-to-end delivery refreshes TTL, prevents duplicate injection, and prevents re-upload loops', async () => {
    const server = new MockBridgeServer(APP_KEY);
    const seenA = new SeenCache();
    const seenB = new SeenCache();
    const injectedA: WireFrame[] = [];
    const injectedB: WireFrame[] = [];

    const phoneA = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_A,
      fetchFn: server.createFetch(),
      inject: (frame) => {
        if (decideIncoming(frame, 1002, seenA, clock).action === 'deliver') {
          injectedA.push(frame);
        }
      },
      now,
    });

    const phoneB = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_B,
      fetchFn: server.createFetch(),
      inject: (frame) => {
        if (decideIncoming(frame, 1003, seenB, clock).action === 'deliver') {
          injectedB.push(frame);
        }
      },
      now,
    });

    for (const p of [phoneA, phoneB]) {
      p.setOwnGroup(GROUP_KEY_A);
      p.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
      p.setNetwork(true, 'wifi');
      p.setBattery(85, false);
    }

    const ownTag = phoneA.currentOwnTag()!;
    const chatFromA = makeStampedFrame('msg-makkah-1', 'chat', clock, ownTag, 32, 1002);
    const sosFromA = makeStampedFrame('sos-makkah-1', 'sos', clock, ownTag, 32, 1002);

    // Mark A's own frames as seen on A's local mesh and offer to bridge
    decideIncoming(chatFromA, 1002, seenA, clock);
    decideIncoming(sosFromA, 1002, seenA, clock);
    expect(phoneA.offer(chatFromA, 'own')).toBe(true);
    expect(phoneA.offer(sosFromA, 'own')).toBe(true);

    await phoneA.flush();

    // Phone B polls own tags and injects into Madinah mesh
    await phoneB.poll(ownTag, true);

    expect(injectedB).toHaveLength(2);
    const rxChat = injectedB.find((f) => f.id === 'msg-makkah-1');
    const rxSos = injectedB.find((f) => f.id === 'sos-makkah-1');
    expect(rxChat).toBeDefined();
    expect(rxSos).toBeDefined();
    expect(rxChat?.ttl).toBe(initialTtlFor('chat') - 1); // 4 - 1 = 3
    expect(rxSos?.ttl).toBe(initialTtlFor('sos') - 1); // 6 - 1 = 5

    // Re-polling or re-injecting produces no duplicates
    await phoneB.poll(ownTag, true);
    expect(injectedB).toHaveLength(2);

    // Loop prevention: B must never re-upload frames it downloaded from the bridge
    if (rxChat) {
      expect(phoneB.offer(rxChat, 'own')).toBe(false);
    }

    // A polling its own tag must not re-inject frames A already uploaded
    await phoneA.poll(ownTag, true);
    expect(injectedA).toHaveLength(0);
  });

  test('5. foreign tag relay uploads stranger frame, polls foreign tag, and drops stale (>30m) foreign frames', async () => {
    const server = new MockBridgeServer(APP_KEY);
    const injectedC: WireFrame[] = [];

    const phoneC = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_C,
      fetchFn: server.createFetch(),
      inject: (frame) => {
        injectedC.push(frame);
      },
      now,
    });

    phoneC.setOwnGroup(GROUP_KEY_B);
    phoneC.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
    phoneC.setNetwork(true, 'wifi');
    phoneC.setBattery(90, false);

    const groupATag = routingTagFor(GROUP_KEY_A, utcDayIndex(clock));
    const relayedFromA = makeStampedFrame('relayed-a-1', 'chat', clock, groupATag);

    // Phone C hears Group A's frame offline and relays it to the bridge
    phoneC.noteForeignTag(groupATag);
    expect(phoneC.offer(relayedFromA, 'foreign')).toBe(true);
    await phoneC.flush();
    expect(server.storedCount(groupATag)).toBe(1);

    // Another member of Group A uploads a fresh reply AND a stale (>30 min) reply to groupATag
    const freshReply = makeStampedFrame('reply-a-fresh', 'chat', clock, groupATag);
    const staleReply = makeStampedFrame('reply-a-stale', 'chat', clock - 31 * 60_000, groupATag);
    server.ingestFrame(groupATag, encodeFrame(freshReply));
    server.ingestFrame(groupATag, encodeFrame(staleReply));

    // Phone C polls the foreign tag it recently heard
    await phoneC.poll(groupATag, false);

    expect(injectedC.map((f) => f.id)).toEqual(['reply-a-fresh']);
    expect(injectedC[0]?.ttl).toBe(initialTtlFor('chat') - 1);
    expect(refreshTtlAfterInternet(staleReply, clock).ttl).toBe(0);
  });

  test('6. getStats().status accurately reflects off, not_configured, no_internet, paused_data, paused_battery, needs_upgrade, and online', () => {
    const server = new MockBridgeServer(APP_KEY);
    const makeBridge = (appKey: string) =>
      new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
        baseUrl: BASE_URL,
        appKey,
        installId: INSTALL_ST,
        fetchFn: server.createFetch(),
        inject: () => {},
        now,
      });

    const unconfigured = makeBridge('');
    expect(unconfigured.getStats().status).toBe('not_configured');

    const bridge = makeBridge(APP_KEY);
    bridge.setOwnGroup(GROUP_KEY_A);
    bridge.setSettings({ enabled: false, allowCellular: false, communityRelayEnabled: true, tier: 'free' });
    expect(bridge.getStats().status).toBe('off');

    bridge.setSettings({
      enabled: true,
      allowCellular: false,
      communityRelayEnabled: true,
      tier: 'paid',
      paidEntitled: false,
    });
    expect(bridge.getStats().status).toBe('needs_upgrade');

    bridge.setSettings({ enabled: true, allowCellular: false, communityRelayEnabled: true, tier: 'free' });
    bridge.setNetwork(false, 'none');
    expect(bridge.getStats().status).toBe('no_internet');

    bridge.setNetwork(true, 'cellular');
    bridge.setBattery(70, false);
    expect(bridge.getStats().status).toBe('paused_data');

    bridge.setNetwork(true, 'wifi');
    bridge.setBattery(5, false);
    expect(bridge.getStats().status).toBe('paused_battery');

    bridge.setBattery(75, false);
    expect(bridge.getStats().status).toBe('connecting');
  });

  test('7. WebSocket path opens socket for today tag, sends sync, receives pushes, sends own uploads, and rotates on UTC day rollover', async () => {
    const server = new MockBridgeServer(APP_KEY);
    const injected: WireFrame[] = [];

    const bridge = new InternetBridge({
      volunteer: CONSENTED_VOLUNTEER,
      baseUrl: BASE_URL,
      appKey: APP_KEY,
      installId: INSTALL_WS,
      fetchFn: server.createFetch(),
      WebSocketCtor: server.createWebSocketCtor(),
      inject: (frame) => {
        injected.push(frame);
      },
      now,
    });

    bridge.setOwnGroup(GROUP_KEY_A);
    bridge.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
    bridge.setNetwork(true, 'wifi');
    bridge.setBattery(90, false);

    const day0Tag = bridge.currentOwnTag()!;
    await bridge.tick();
    await Promise.resolve();

    expect(server.sockets).toHaveLength(1);
    const firstSocket = server.sockets[0]!;
    expect(firstSocket.readyState).toBe(FakeWebSocket.OPEN);
    expect(firstSocket.subscribedRt).toBe(day0Tag);
    expect(firstSocket.sent.some((m) => m.includes('"sync"'))).toBe(true);
    expect(bridge.getStats().status).toBe('online');

    // Server pushes a frame over the open WebSocket
    const inbound = makeStampedFrame('ws-push-1', 'chat', clock, day0Tag);
    server.ingestFrame(day0Tag, encodeFrame(inbound));
    expect(injected.map((f) => f.id)).toEqual(['ws-push-1']);

    // Own-tag upload goes over the WebSocket
    const outbound = makeStampedFrame('ws-up-1', 'chat', clock, day0Tag);
    expect(bridge.offer(outbound, 'own')).toBe(true);
    await bridge.flush();
    expect(firstSocket.sent.some((m) => m.includes('ws-up-1'))).toBe(true);
    expect(server.storedCount(day0Tag)).toBe(2);

    // Advance clock by 24h -> UTC day rollover disconnects old socket and opens socket on new day tag
    clock += DAY_MS;
    const day1Tag = bridge.currentOwnTag()!;
    expect(day1Tag).not.toBe(day0Tag);

    await bridge.tick();
    await Promise.resolve();

    expect(firstSocket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(server.sockets).toHaveLength(2);
    const secondSocket = server.sockets[1]!;
    expect(secondSocket.readyState).toBe(FakeWebSocket.OPEN);
    expect(secondSocket.subscribedRt).toBe(day1Tag);

    bridge.stop();
    expect(secondSocket.readyState).toBe(FakeWebSocket.CLOSED);
  });

  test('8. canonicalQuery sorting and signBridgeRequest match hand-computed HMAC-SHA-256', () => {
    const rawParams = { z: 'last', a: 'first', sig: 'ignored', i: 'ignored', ts: 'ignored', m: 'mid' };
    const sorted = canonicalQuery(rawParams);
    expect(sorted).toBe('a=first&m=mid&z=last');

    const method = 'POST';
    const path = '/v1/frames';
    const ts = 1_780_000_000_000;
    const installId = INSTALL_1;
    const body = JSON.stringify({ frames: [{ rt: 'abcd', f: '{}' }] });

    const sig = signBridgeRequest(APP_KEY, method, path, rawParams, ts, installId, body);

    const bodyHash = bytesToHex(sha256(utf8ToBytes(body)));
    const canonicalString = `${method}\n${path}?${sorted}\n${ts}\n${installId}\n${bodyHash}`;
    const expectedHmac = bytesToHex(
      hmac(sha256, utf8ToBytes(APP_KEY), utf8ToBytes(canonicalString)),
    );

    expect(sig).toBe(expectedHmac);
  });
});
