/**
 * Independent review D-2 and D-3 (2026-12-07): no silent replacement identity.
 * D-2: one transient SecureStore error made DirectKeys use a session-only X25519 key for the whole process.
 * D-3 / P0-A A4 (a): an empty profile seed slot while the hydrated encrypted profile shows an earlier identity made a
 *      new Ed25519 identity (another user id). FIXED by A4 (2026-12-07): the former test.failing guards are ordinary
 *      tests. The multi-phone failures that blocked it were a harness leak (stage-a4/root-cause.md), fixed first.
 */
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const get = SecureStore.getItemAsync as jest.Mock;
const set = SecureStore.setItemAsync as jest.Mock;
const DM_SLOT = 'umrah_dm_x25519_v10_2';
const SEED_SLOT = 'umrah_identity_ed25519_v10_2';

let slots: Map<string, string>;
beforeEach(async () => {
  await AsyncStorage.clear(); // A4: the identity marker of an earlier case is earlier-identity evidence
  // A4 r3: so is the encrypted activation record of an identity an earlier case activated (setup only: a clean phone).
  await require('@/store/secureKv').secureRemoveItem('smartpath_profile_identity_activated_v1');
  slots = new Map();
  get.mockReset();
  set.mockReset();
  get.mockImplementation(async (k: string) => slots.get(k) ?? null);
  set.mockImplementation(async (k: string, v: string) => void slots.set(k, v));
});

/** The process-wide manager as a newly started app sees it (nothing loaded yet). */
const freshDirectKeys = () => {
  const m = require('@/engines/DirectKeys').directKeys;
  Object.assign(m, { priv: null, pub: null, loading: null, durable: false });
  return m as { ensure(): Promise<void>; publicKey(): string | null; hasDurableIdentity(): boolean };
};

describe('D-2 DirectKeys never uses a session-only replacement key', () => {
  // A4 fix r1 (2026-12-07): a first X25519 key is created only on a proven first install. These cases start from one:
  // the encrypted profile was consulted and holds no identity (setup only; every assertion is unchanged).
  beforeEach(() => {
    require('@/engines/ProfileIdentity').registerIdentityEvidence(async () => ({ hydrated: true, profileKeyHex: '', userId: '' }));
  });
  afterAll(() => {
    require('@/engines/ProfileIdentity').registerIdentityEvidence(null);
  });

  test('a transient read error is retried within the call and loads the stored key', async () => {
    const a = freshDirectKeys();
    await a.ensure();
    const durable = a.publicKey();
    expect(durable).toBeTruthy();
    get.mockRejectedValueOnce(new Error('KeyStore busy'));
    const b = freshDirectKeys();
    await b.ensure();
    expect(b.publicKey()).toBe(durable);
    expect(b.hasDurableIdentity()).toBe(true);
  });

  test('a store that cannot be read gives no key and writes nothing; a later ensure() loads the stored key', async () => {
    const a = freshDirectKeys();
    await a.ensure();
    const durable = a.publicKey();
    set.mockClear();
    get.mockImplementation(async () => { throw new Error('KeyStore busy'); });
    const b = freshDirectKeys();
    await expect(b.ensure()).resolves.toBeUndefined();
    expect(b.publicKey()).toBeNull();
    expect(b.hasDurableIdentity()).toBe(false);
    expect(set).not.toHaveBeenCalled();
    get.mockImplementation(async (k: string) => slots.get(k) ?? null);
    await b.ensure();
    expect(b.publicKey()).toBe(durable);
    expect(b.hasDurableIdentity()).toBe(true);
  });

  test('a new key that cannot be saved is not used', async () => {
    set.mockImplementation(async () => { throw new Error('no keystore'); });
    const a = freshDirectKeys();
    await a.ensure();
    expect(a.publicKey()).toBeNull();
    expect(a.hasDurableIdentity()).toBe(false);
  });

  test('a malformed stored key is never overwritten or replaced', async () => {
    slots.set(DM_SLOT, 'AAAA');
    const a = freshDirectKeys();
    await a.ensure();
    expect(a.publicKey()).toBeNull();
    expect(set).not.toHaveBeenCalled();
    expect(slots.get(DM_SLOT)).toBe('AAAA');
  });
});

describe('D-3 / A4 (a): an empty profile seed slot never silently becomes a new identity', () => {
  const RECOVERY = 'PROFILE_IDENTITY_RECOVERY_REQUIRED';
  const UNAVAILABLE = 'PROFILE_IDENTITY_UNAVAILABLE';
  type Evidence = () => Promise<{ hydrated: boolean; profileKeyHex: string; userId: string }>;
  const load = () => require('@/engines/ProfileIdentity') as { ProfileIdentityManager: new (ev?: Evidence) => { ensure(): Promise<{ publicKeyHex: string; userId: string }>; userId(): string | null } };

  test('the hydrated profile has a key: ensure rejects as recovery required and writes nothing', async () => {
    const { ProfileIdentityManager } = load();
    const first = await new ProfileIdentityManager(async () => ({ hydrated: true, profileKeyHex: '', userId: '' })).ensure();
    slots.delete(SEED_SLOT); // the seed slot reads empty, the encrypted profile still has the identity
    set.mockClear();
    const m = new ProfileIdentityManager(async () => ({ hydrated: true, profileKeyHex: first.publicKeyHex, userId: first.userId }));
    await expect(m.ensure()).rejects.toThrow(RECOVERY);
    expect(m.userId()).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });

  test('the hydrated profile has only a derived HUR- id: recovery required', async () => {
    const { ProfileIdentityManager } = load();
    const m = new ProfileIdentityManager(async () => ({ hydrated: true, profileKeyHex: '', userId: 'HUR-9KY8' }));
    await expect(m.ensure()).rejects.toThrow(RECOVERY);
    expect(set).not.toHaveBeenCalled();
  });

  test('the profile could not be consulted: temporarily unavailable, nothing written, a later call succeeds', async () => {
    const { ProfileIdentityManager } = load();
    let hydrated = false;
    const m = new ProfileIdentityManager(async () => ({ hydrated, profileKeyHex: '', userId: '' }));
    await expect(m.ensure()).rejects.toThrow(UNAVAILABLE);
    expect(set).not.toHaveBeenCalled();
    hydrated = true;
    await expect(m.ensure()).resolves.toMatchObject({ userId: expect.stringMatching(/^HUR-/) });
  });

  test('a true first run (no earlier identity anywhere) creates and saves one identity', async () => {
    const { ProfileIdentityManager } = load();
    const id = await new ProfileIdentityManager(async () => ({ hydrated: true, profileKeyHex: '', userId: '' })).ensure();
    expect(id.userId).toMatch(/^HUR-/);
    expect(set.mock.calls.filter(([k]) => k === SEED_SLOT)).toHaveLength(1);
  });

  test('the default manager consults the hydrated encrypted profile', async () => {
    const { useAppStore } = require('@/store/useAppStore');
    const { ProfileIdentityManager } = load();
    await new Promise((r) => setTimeout(r, 50));
    useAppStore.setState({ profile: { ...useAppStore.getState().profile, ed25519PublicKeyHex: 'ab'.repeat(32) } });
    await expect(new ProfileIdentityManager().ensure()).rejects.toThrow(RECOVERY);
  });
});
