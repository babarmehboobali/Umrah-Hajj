/**
 * B3.3 item 13 (RoamMesh review finding P2PMeshBridge.ts:799, checked in Hajj): a release build with the bridge held
 * must not call attestation or any HMAC-signed endpoint, even if a legacy key was injected at build time.
 * Hajj already gates both on meshInternetBridgePermitted(); this test pins it.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { meshBridgeKey: 'legacy-shared-key', meshBridgeUrl: 'https://bridge.example' } } } }));
import * as fs from 'fs';
import * as path from 'path';
import {
  INTERNET_BRIDGE_SECURITY_HOLD,
  deviceQaBridgeUrl,
  getLinksBridgeConfig,
  getMeshInternetBridgeConfig,
  meshInternetBridgePermitted,
} from '@/config/bridge';
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { makeFrame } from '@/mesh/MeshProtocol';

describe('B3.3 item 13: release build with the bridge held', () => {
  const saved = { b: process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE, u: process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL };
  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE;
    delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL;
  });
  afterAll(() => {
    if (saved.b !== undefined) process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE = saved.b;
    if (saved.u !== undefined) process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL = saved.u;
  });

  it('the hold is on, no QA URL, so the bridge is not permitted and the links endpoint is unconfigured', () => {
    expect(INTERNET_BRIDGE_SECURITY_HOLD).toBe(true);
    expect(deviceQaBridgeUrl()).toBeNull();
    expect(meshInternetBridgePermitted()).toBe(false);
    expect(getMeshInternetBridgeConfig().auth).toBe('hmac'); // the injected key exists ...
    expect(getLinksBridgeConfig().isConfigured).toBe(false); // ... but /v1/links never gets it
    expect(getLinksBridgeConfig().appKey).toBe('');
  });

  it('the engine passes no key and starts neither attestation nor the health probe unless permitted', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/const meshBridgeKey = bridgePermitted && bridgeCfg\.auth === 'hmac' \? bridgeCfg\.appKey : '';/);
    expect(src).toMatch(/if \(bridgePermitted && \(bridgeCfg\.auth === 'hmac' \|\| deviceSigner\)\) void ensureAttestSession\(/);
    expect(src).toMatch(/const reachability = bridgePermitted\s*\?/);
    expect((src.match(/ensureAttestSession\(/g) ?? []).length).toBe(1);
  });

  it('a bridge built as in a release build (no key, no device signer) makes no request at all', async () => {
    const fetchFn = jest.fn();
    const NOW = 1_780_000_000_000;
    const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const b = new InternetBridge({ baseUrl: 'https://bridge.example', appKey: '', installId: '1'.repeat(32), fetchFn: fetchFn as unknown as typeof fetch, inject: () => undefined, now: () => NOW });
    b.setNetwork(true, 'wifi');
    b.setOwnGroup(KEY);
    b.setBattery(90, false);
    const env = { nonceHex: '0123456789abcdef01234567', senderId: 1, timestampMs: NOW, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };
    expect(b.offer({ ...makeFrame('g000000000000001', 1, 'chat', env), rt: routingTagFor(KEY, utcDayIndex(NOW)) }, 'own')).toBe(false);
    await b.tick();
    await b.tick();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(b.getStats().status).toBe('not_configured');
  });

  it('no other module signs a request with the legacy key outside the bridge config gate', () => {
    const root = path.join(__dirname, '../src');
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && fs.readFileSync(p, 'utf8').includes('signBridgeRequest(')) hits.push(path.relative(root, p));
      }
    };
    walk(root);
    // InternetBridge (key only when permitted), internetLinks / linkProtocol (getLinksBridgeConfig: unconfigured under
    // the hold), P2PMeshBridge (passes the signer to attestation only when permitted).
    expect(hits.sort()).toEqual(['interop/bridge/linkProtocol.ts', 'interop/internetLinks.ts', 'mesh/InternetBridge.ts']);
  });
});
