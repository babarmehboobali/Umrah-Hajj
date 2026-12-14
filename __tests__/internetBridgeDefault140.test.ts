/**
 * t610u: the internet bridge is ON by default on a fresh install AND after upgrading from 1.3.0 / 11.8.0, unless the USER
 * explicitly turned it off (explicit marker). A saved `false` that nobody chose (older blob, family guard) is migrated to ON.
 */
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    getRandomBytes: jest.fn((n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    digestStringAsync: jest.fn(async (_a: string, s: string) => nodeCrypto.createHash('sha256').update(s).digest('hex')),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
});
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import { useAppStore } from '@/store/useAppStore';

const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
type Persist = { merge: (p: unknown, c: unknown) => any; partialize: (s: any) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const fresh = () => ({ ...useAppStore.getState() });

describe('internet bridge default ON (t610u)', () => {
  test('fresh install: ON and not marked as a user opt-out', () => {
    const s = useAppStore.getState();
    expect(s.internetBridgeEnabled).toBe(true);
    expect(s.internetBridgeUserOff).toBe(false);
    expect(opts().merge(undefined, fresh()).internetBridgeEnabled).toBe(true);
    expect(opts().merge({ onboardingComplete: false }, fresh()).internetBridgeEnabled).toBe(true);
  });

  test('upgrade from 1.3.0 / 11.8.0: a saved ON stays ON; a missing key becomes ON', () => {
    expect(opts().merge({ internetBridgeEnabled: true, onboardingComplete: true }, fresh()).internetBridgeEnabled).toBe(true);
    expect(opts().merge({ onboardingComplete: true, communityRelayEnabled: true }, fresh()).internetBridgeEnabled).toBe(true);
  });

  test('upgrade: a saved OFF that the user never chose (no explicit marker) is migrated to ON', () => {
    const old = { internetBridgeEnabled: false, onboardingComplete: true, rangeNoticeSeen: true };
    expect(opts().merge(old, fresh()).internetBridgeEnabled).toBe(true);
    expect(opts().merge({ internetBridgeEnabled: false, internetBridgeUserOff: false }, fresh()).internetBridgeEnabled).toBe(true);
  });

  test('an explicit user OFF (Settings or the notice) is remembered and survives restarts and updates', () => {
    useAppStore.getState().setInternetBridgeEnabled(false);
    const saved = opts().partialize(useAppStore.getState());
    expect(saved.internetBridgeEnabled).toBe(false);
    expect(saved.internetBridgeUserOff).toBe(true);
    expect(opts().merge(saved, fresh()).internetBridgeEnabled).toBe(false);
    useAppStore.getState().setInternetBridgeEnabled(true);
    const back = opts().partialize(useAppStore.getState());
    expect(back.internetBridgeUserOff).toBe(false);
    expect(opts().merge(back, fresh()).internetBridgeEnabled).toBe(true);
  });

  test('a policy write (family guard) turns it off without marking a user opt-out, so the default returns', () => {
    useAppStore.getState().setInternetBridgePolicy(false);
    const saved = opts().partialize(useAppStore.getState());
    expect(saved.internetBridgeEnabled).toBe(false);
    expect(saved.internetBridgeUserOff).toBe(false);
    expect(opts().merge(saved, fresh()).internetBridgeEnabled).toBe(true);
    useAppStore.getState().setInternetBridgePolicy(true);
  });

  test('Settings and the first-launch notice are the only places that record a user choice', () => {
    expect(read('src/components/mesh/RangeNoticeBanner.tsx')).toContain('setInternetBridgeEnabled(v)');
    // B3.4 RC: Settings' switch for own internet messages is in the relay section (rendered only by settings.tsx).
    expect(read('src/components/mesh/RelayControlsSection.tsx')).toContain('useAppStore.getState().setInternetBridgeEnabled(v)');
    expect(read('app/(modals)/settings.tsx')).toContain('<RelayControlsSection');
  });

  test('the bridge controller starts from the stored switch on launch', () => {
    expect(read('src/engines/P2PMeshBridge.ts')).toContain('this.internetBridgeEnabled = appState.internetBridgeEnabled');
  });
});
