/** Bridge config gate: the hold stays on unless BOTH device-qa variables are set; release behaviour is unchanged. */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { meshBridgeUrl: 'https://legacy.bridge.test/', meshBridgeKey: 'legacy-key-not-real', meshBridgeTier: 'free' } } } }));

type BridgeConfigModule = typeof import('@/config/bridge');

const KEYS = ['EXPO_PUBLIC_SMARTPATH_BRIDGE', 'EXPO_PUBLIC_SMARTPATH_BRIDGE_URL'] as const;
const saved: Record<string, string | undefined> = {};

function load(env: Partial<Record<(typeof KEYS)[number], string>>): BridgeConfigModule {
  for (const k of KEYS) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  let mod: BridgeConfigModule | undefined;
  jest.isolateModules(() => {
    mod = jest.requireActual('@/config/bridge') as BridgeConfigModule;
  });
  return mod!;
}

beforeAll(() => {
  for (const k of KEYS) saved[k] = process.env[k];
});
afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('mesh bridge config gate', () => {
  it('no variables: hold on, mark off, mesh bridge config is exactly the legacy one', () => {
    const m = load({});
    expect(m.INTERNET_BRIDGE_SECURITY_HOLD).toBe(true);
    expect(m.meshInternetBridgePermitted()).toBe(false);
    expect(m.deviceQaBridgeUrl()).toBeNull();
    expect(m.SMARTPATH_BRIDGE_BUILD_MARK).toBe('smartpath-bridge:off');
    expect(m.getMeshInternetBridgeConfig()).toEqual({ ...m.getMeshBridgeConfig(), auth: 'hmac' });
    expect(m.getMeshBridgeConfig()).toEqual({ baseUrl: 'https://legacy.bridge.test', appKey: 'legacy-key-not-real', tier: 'free', isConfigured: true });
  });

  it.each([
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: '' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: '   ' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'ftp://10.0.2.2:8787' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: '10.0.2.2:8787' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://user@evil.test' }],
    // Stage 1 review: origin only (the client signs /v1/..., a path prefix could never authenticate).
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'https://staging.example/bridge' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787/v1/' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787?x=1' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787#f' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'DEVICE-QA', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: '1', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787' }],
  ])('only one condition (%j): still held, legacy config', (env) => {
    const m = load(env);
    expect(m.meshInternetBridgePermitted()).toBe(false);
    expect(m.getMeshInternetBridgeConfig()).toEqual({ ...m.getMeshBridgeConfig(), auth: 'hmac' });
  });

  it('device-qa with an explicit http(s) URL: permitted, that URL, device auth, configured without an app key', () => {
    const m = load({ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: ' http://10.0.2.2:8787/ ' });
    expect(m.meshInternetBridgePermitted()).toBe(true);
    expect(m.SMARTPATH_BRIDGE_BUILD_MARK).toBe('smartpath-bridge:device-qa');
    expect(m.getMeshInternetBridgeConfig()).toEqual({ baseUrl: 'http://10.0.2.2:8787', appKey: '', tier: 'free', isConfigured: true, auth: 'device' });
    // The separate linked-networks service keeps the legacy config.
    expect(m.getMeshBridgeConfig().baseUrl).toBe('https://legacy.bridge.test');
    const s = load({ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'https://staging.bridge.test' });
    expect(s.getMeshInternetBridgeConfig().baseUrl).toBe('https://staging.bridge.test');
  });

  it('the security hold constant is what the gate reads (Stage 1 review: it was dead code)', () => {
    const m = load({ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787' });
    expect(m.bridgePermittedBy(true, null)).toBe(false);
    expect(m.bridgePermittedBy(true, 'http://10.0.2.2:8787')).toBe(true);
    expect(m.bridgePermittedBy(false, null)).toBe(true);
    const src = require('fs').readFileSync(require('path').join(__dirname, '../src/config/bridge.ts'), 'utf8') as string;
    expect(src).toMatch(/export function meshInternetBridgePermitted\(\): boolean \{\n\s+return bridgePermittedBy\(INTERNET_BRIDGE_SECURITY_HOLD, deviceQaBridgeUrl\(\)\);/);
    expect(src).not.toMatch(/stays OFF in every build/); // the old comment was wrong for QA builds
  });

  it('the variables are written literally on process.env (so Metro inlines them)', () => {
    const read = (f: string) => require('fs').readFileSync(require('path').join(__dirname, f), 'utf8') as string;
    // B3.3: deviceQaBridgeUrl moved to src/config/bridgeQa.ts (no expo-constants import); bridge.ts re-exports it.
    const src = read('../src/config/bridge.ts') + read('../src/config/bridgeQa.ts');
    expect(read('../src/config/bridgeQa.ts')).toContain("if (process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE !== 'device-qa') return null;");
    expect(src).toContain("process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE === 'device-qa'");
    expect(src).toContain('process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL');
    expect(src).toMatch(/process\.env\.EXPO_PUBLIC_SMARTPATH_BRIDGE === 'device-qa' \? 'smartpath-bridge:device-qa' : 'smartpath-bridge:off'/);
  });
});
