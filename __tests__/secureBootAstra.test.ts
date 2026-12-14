/**
 * P0-A / A3 (integration plan, owner decisions D1+D2+D3+D6, 2026-12-07): the app runtime never starts on locked
 * storage; HydrationGate no longer opens the app after 4 s; the gate offers Retry, the D2 new store only when a retry
 * cannot help, a degraded SOS that stores nothing, and localised text for all 26 languages (drafts labelled).
 */
import fs from 'node:fs';
import path from 'node:path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('A3 secure boot decision', () => {
  beforeEach(async () => { await AsyncStorage.clear(); });

  test('A3-h1 a failing probe blocks the app runtime; nothing is removed or cleared', async () => {
    const boot = require('@/features/secureBoot/secureBoot');
    const removes = jest.spyOn(AsyncStorage, 'removeItem');
    const clears = jest.spyOn(AsyncStorage, 'clear');
    removes.mockClear(); clears.mockClear();
    const store = { persist: { rehydrate: jest.fn(), hasHydrated: () => true } };
    const state = await boot.checkSecureBoot([store], async () => { throw new Error('SECURE_STORAGE_UNAVAILABLE'); });
    expect(state).toBe('blocked');
    expect(boot.shouldMountApp(state)).toBe(false);
    expect(boot.shouldMountApp('checking')).toBe(false);
    expect(store.persist.rehydrate).not.toHaveBeenCalled();
    expect(removes).not.toHaveBeenCalled();
    expect(clears).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  test('A3-h2 a store that did not hydrate blocks the runtime', async () => {
    const { checkSecureBoot } = require('@/features/secureBoot/secureBoot');
    const ok = { persist: { rehydrate: jest.fn(), hasHydrated: () => true } };
    const failed = { persist: { rehydrate: jest.fn(async () => undefined), hasHydrated: () => false } };
    expect(await checkSecureBoot([ok, failed], async () => null)).toBe('blocked');
    expect(await checkSecureBoot([ok], async () => null)).toBe('safe');
  });

  test('A3-h3 with real locked storage the gate blocks; Retry reopens the same store once it works', async () => {
    const kv = require('@/store/secureKv');
    const boot = require('@/features/secureBoot/secureBoot');
    const realOpen = jest.requireMock('expo-sqlite').openDatabaseAsync;
    let fail = true;
    kv.__setSecureDbOpener(async (name: string) => { if (fail) throw new Error('database is locked'); return realOpen(name); });
    const store = { persist: { rehydrate: jest.fn(), hasHydrated: () => true } };
    expect(await boot.checkSecureBoot([store])).toBe('blocked');
    expect(boot.canOfferNewProtectedStore()).toBe(false); // a retry can still help: no D2 choice
    fail = false;
    expect(await boot.checkSecureBoot([store])).toBe('blocked'); // no silent re-open without Retry
    boot.retrySecureBoot();
    expect(await boot.checkSecureBoot([store])).toBe('safe');
    expect(store.persist.rehydrate).toHaveBeenCalledTimes(1);
  });

  test('A3-d2 the new-store choice is offered only when a retry cannot help', async () => {
    const kv = require('@/store/secureKv');
    const boot = require('@/features/secureBoot/secureBoot');
    kv.__setSecureDbOpener(async () => { throw new Error('file is not a database'); });
    expect(await boot.checkSecureBoot([])).toBe('blocked');
    expect(boot.canOfferNewProtectedStore()).toBe(true);
  });

  test('A3-sos degraded SOS dials emergency numbers for the region (Saudi Arabia when unknown) and stores nothing', async () => {
    const boot = require('@/features/secureBoot/secureBoot');
    const sets = jest.spyOn(AsyncStorage, 'setItem');
    sets.mockClear();
    expect(boot.degradedSosNumbers('SA')).toEqual(['911', '997', '998']);
    expect(boot.degradedSosNumbers('GB')).toEqual(['999']);
    expect(boot.degradedSosNumbers(undefined)).toEqual(['911', '997', '998']);
    expect(sets).not.toHaveBeenCalled();
  });

  test('A3-report the shareable report holds only the error code, mode and app version', async () => {
    const kv = require('@/store/secureKv');
    const boot = require('@/features/secureBoot/secureBoot');
    kv.__setSecureDbOpener(async () => { throw new Error('file is not a database'); });
    await boot.checkSecureBoot([]);
    expect(boot.storageProblemReport('1.2.3')).toBe('SmartPath storage problem\nmode: locked\ncode: SECURE_DB_WRONG_KEY_RECOVERY_REQUIRED\napp: 1.2.3');
  });
});

describe('A3 wiring', () => {
  test('A3-l _layout mounts HydrationGate and AppRuntime only inside SecureBootstrapGate', () => {
    const src = read('app/_layout.tsx');
    expect(src).toMatch(/<SecureBootstrapGate>\s*<HydrationGate>[\s\S]*<AppRuntime \/>[\s\S]*<\/HydrationGate>\s*<\/SecureBootstrapGate>/);
    expect(src).toContain('watchTechnicalReports');
    expect(src).toContain('refreshDeniedPermissions');
    expect(src).toContain('report-problem');
  });

  test('A3-i HydrationGate never forces the app open on stores that did not hydrate', () => {
    const src = read('src/components/HydrationGate.tsx');
    expect(src).not.toMatch(/setTimeout\(\(\)\s*=>\s*setReady\(true\)/);
    expect(src).toMatch(/setTimeout\(check,\s*4000\)/);
  });

  test('A3-s the gate hydrates every private store before the app runs', () => {
    const src = read('src/components/SecureBootstrapGate.tsx');
    for (const name of ['useAppStore', 'useMeshStore', 'useVaultStore', 'useFriendsStore', 'useFriendChatStore', 'useMeshLinkStore', 'useChatStore']) {
      expect(src).toMatch(new RegExp(`SECURE_BOOT_STORES = \\[[^\\]]*\\b${name}\\b`));
    }
    expect(src).not.toMatch(/removeItem|\.clear\(|deleteItemAsync/);
  });
});

describe('A3 / D6 gate text', () => {
  test('A3-t every one of the 26 languages has every string; only English is unlabelled', () => {
    const { STORAGE_GATE_STRINGS, storageGateIsDraft } = require('@/i18n/storageGateStrings');
    const { APP_LANGUAGE_IDS } = require('@/i18n/resolveLanguage');
    const keys = Object.keys(STORAGE_GATE_STRINGS.en);
    expect(APP_LANGUAGE_IDS).toHaveLength(26);
    for (const lang of APP_LANGUAGE_IDS) {
      const s = STORAGE_GATE_STRINGS[lang];
      expect(Object.keys(s).sort()).toEqual([...keys].sort());
      for (const k of keys) expect(String(s[k]).trim().length).toBeGreaterThan(0);
      expect(s.call).toContain('{number}');
      expect(storageGateIsDraft(lang)).toBe(lang !== 'en');
      if (lang !== 'en') expect(s.body).not.toBe(STORAGE_GATE_STRINGS.en.body);
    }
  });
});
