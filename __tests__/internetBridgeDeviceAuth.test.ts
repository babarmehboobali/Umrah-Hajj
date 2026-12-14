/** InternetBridge in device mode: every request (POST, GET, WebSocket upgrade, attestation) carries a valid dk1 signature. */
import { ed25519 } from '@noble/curves/ed25519';
import { hexToBytes } from '@noble/hashes/utils';
import { InternetBridge, routingTagFor, utcDayIndex, type WebSocketLike } from '@/mesh/InternetBridge';
import { makeFrame } from '@/mesh/MeshProtocol';
import { dk1Canonical } from '@/mesh/bridgeDeviceAuth/deviceAuth';
import { createBridgeDeviceSigner, nobleDeviceAuthCrypto } from '@/mesh/bridgeDeviceAuth/signer';
import { ensureAttestSession, resetAttestForTests } from '@/mesh/BridgeAttest';
import { signBridgeRequest } from '@/mesh/InternetBridge';

const NOW = 1_796_150_000_000;
const SEED = Uint8Array.from({ length: 32 }, (_, i) => 100 + i);
const GROUP_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const BASE = 'http://10.0.2.2:8787';

interface Seen { method: string; url: URL; headers: Record<string, string>; body: string }

function b64urlToBytes(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64url'));
}

/** What the Worker's verifyDk1 checks, with @noble (the Worker itself is exercised by its Node tests and the smoke run). */
function verify(method: string, url: URL, cred: Record<string, string>, body: string): boolean {
  const pub = b64urlToBytes(cred.pub!);
  const params: Record<string, string> = {};
  url.searchParams.forEach((v, k) => { params[k] = v; });
  const canonical = dk1Canonical(nobleDeviceAuthCrypto, { method, host: url.host, path: url.pathname, params, ts: Number(cred.ts), body }, cred.install!);
  return ed25519.verify(hexToBytes(cred.sig!), new TextEncoder().encode(canonical), pub);
}

function headerCred(h: Record<string, string>): Record<string, string> {
  return { auth: h['x-umb-auth']!, install: h['x-umb-install']!, ts: h['x-umb-ts']!, pub: h['x-umb-pub']!, sig: h['x-umb-sig']! };
}

function makeFetch(seen: Seen[], responder: (s: Seen) => unknown): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const s: Seen = { method: (init?.method ?? 'GET').toUpperCase(), url: new URL(String(input)), headers: { ...(init?.headers as Record<string, string>) }, body: typeof init?.body === 'string' ? init.body : '' };
    seen.push(s);
    return new Response(JSON.stringify(responder(s)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

class CapturingWs implements WebSocketLike {
  static urls: string[] = [];
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data?: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  constructor(url: string) { CapturingWs.urls.push(url); }
  send(): void {}
  close(): void { this.readyState = 3; }
}

describe('InternetBridge with a dk1 device key', () => {
  const signer = createBridgeDeviceSigner(SEED);

  function makeBridge(seen: Seen[], extra: Partial<ConstructorParameters<typeof InternetBridge>[0]> = {}) {
    const bridge = new InternetBridge({
      baseUrl: `${BASE}/`,
      appKey: '',
      installId: '00000000000000000000000000000000', // ignored: the id comes from the key
      deviceSigner: signer,
      fetchFn: makeFetch(seen, (s) => (s.method === 'POST' ? { ok: true, accepted: 1, duplicates: 0, rejected: 0 } : { ok: true, rt: s.url.searchParams.get('rt'), frames: [], cursor: 0, more: false })),
      WebSocketCtor: CapturingWs,
      inject: () => {},
      now: () => NOW,
      ...extra,
    });
    bridge.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: true, tier: 'free' });
    bridge.setNetwork(true, 'cellular');
    bridge.setBattery(90, false);
    bridge.setOwnGroup(GROUP_KEY);
    return bridge;
  }

  it('is configured without an app key and uses the install id derived from the key', () => {
    const bridge = makeBridge([]);
    expect(bridge.isUsable()).toBe(true);
    expect(bridge.getStats().status).toBe('connecting');
    expect(signer.installId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('without a key and without an app key it stays not configured (the hold, as today)', () => {
    const bridge = makeBridge([], { deviceSigner: null });
    expect(bridge.isUsable()).toBe(false);
    expect(bridge.getStats().status).toBe('not_configured');
  });

  it('POST /v1/frames carries dk1 headers over host:port, path and exact body; no legacy HMAC', async () => {
    const seen: Seen[] = [];
    const bridge = makeBridge(seen);
    const rt = routingTagFor(GROUP_KEY, utcDayIndex(NOW));
    const frame = { ...makeFrame('dk1-frame-0001', 7, 'chat', { timestampMs: NOW, c: 'x' }), rt };
    expect(bridge.offer(frame, 'own')).toBe(true);
    await bridge.flush();
    const post = seen.find((s) => s.method === 'POST')!;
    expect(post.url.pathname).toBe('/v1/frames');
    const cred = headerCred(post.headers);
    expect(cred).toEqual({ auth: 'dk1', install: signer.installId, ts: String(NOW), pub: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), sig: expect.stringMatching(/^[0-9a-f]{128}$/) });
    expect(verify('POST', post.url, cred, post.body)).toBe(true);
    expect(verify('POST', post.url, cred, post.body.replace('dk1-frame', 'dk2-frame'))).toBe(false);
    expect(verify('POST', new URL('http://10.0.2.2:8788/v1/frames'), cred, post.body)).toBe(false);
    expect(post.headers['content-type']).toBe('application/json');
    expect(bridge.getStats().uploaded).toBe(1);
  });

  it('GET /v1/frames signs the sorted query it sends', async () => {
    const seen: Seen[] = [];
    const bridge = makeBridge(seen);
    const rt = routingTagFor(GROUP_KEY, utcDayIndex(NOW));
    await bridge.poll(rt, true);
    const get = seen.find((s) => s.method === 'GET')!;
    expect(get.url.searchParams.get('rt')).toBe(rt);
    expect(get.url.searchParams.get('since')).toBe(String(NOW - 6 * 60 * 60 * 1000));
    const cred = headerCred(get.headers);
    expect(cred.auth).toBe('dk1');
    expect(verify('GET', get.url, cred, '')).toBe(true);
    const changed = new URL(get.url.toString());
    changed.searchParams.set('limit', '49');
    expect(verify('GET', changed, cred, '')).toBe(false);
  });

  it('the WebSocket upgrade carries the dk1 query form signed for the same host', async () => {
    CapturingWs.urls = [];
    const bridge = makeBridge([]);
    await bridge.tick();
    expect(CapturingWs.urls).toHaveLength(1);
    const ws = new URL(CapturingWs.urls[0]!);
    expect(ws.protocol).toBe('ws:');
    expect(ws.host).toBe('10.0.2.2:8787');
    expect(ws.pathname).toBe('/v1/ws');
    const q = Object.fromEntries(ws.searchParams.entries());
    expect(q).toEqual({ rt: routingTagFor(GROUP_KEY, utcDayIndex(NOW)), a: 'dk1', i: signer.installId, ts: String(NOW), pub: expect.any(String), sig: expect.any(String) });
    // The Worker sees http(s)://host/v1/ws?... for the upgrade.
    expect(verify('GET', new URL(`http://${ws.host}${ws.pathname}${ws.search}`), { install: q.i!, ts: q.ts!, pub: q.pub!, sig: q.sig! }, '')).toBe(true);
    bridge.stop();
  });

  it('the attestation call is signed with the device key too', async () => {
    resetAttestForTests();
    const seen: Seen[] = [];
    const fetchFn = makeFetch(seen, (s) => (s.url.pathname === '/v1/health' ? { attest: 'observe' } : { session: 'S' }));
    await ensureAttestSession({ baseUrl: BASE, installId: signer.installId, appKey: '', fetchFn, platform: 'android', getToken: async () => 'TOKEN', sign: signBridgeRequest, deviceSigner: signer, now: () => NOW });
    const post = seen.find((s) => s.url.pathname === '/v1/attest/android')!;
    const cred = headerCred(post.headers);
    expect(cred.auth).toBe('dk1');
    expect(cred.install).toBe(signer.installId);
    expect(verify('POST', post.url, cred, post.body)).toBe(true);
    resetAttestForTests();
  });
});
